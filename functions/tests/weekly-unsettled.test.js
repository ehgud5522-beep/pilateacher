"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { weekOf, lessonLabel, unsettledByInstructor, weeklyUnsettledMessages, runWeeklyUnsettled } = require("../src/weekly-unsettled");

/* 2026-12-05 대표: "매주 금요일마다 알림으로 이번 주 수업 확정 안 된 수업 누구 있다고 알려 줘". */

const KST = (iso) => new Date(`${iso}+09:00`);
const NOW = KST("2026-12-04T18:00:00"); // 금요일 저녁 6시
const lesson = (id, extra) => ({ id, status: "scheduled", instructorId: "kim", clientIds: ["c1"], startsAt: KST("2026-12-01T10:00:00"), ...extra });

test("이번 주 = 월요일 0시(한국 시각)부터", () => {
  const { start, key } = weekOf(NOW);
  assert.equal(key, "2026-11-30");
  assert.equal(start.toISOString(), KST("2026-11-30T00:00:00").toISOString());
  assert.equal(weekOf(KST("2026-11-30T00:30:00")).key, "2026-11-30", "월요일 새벽도 그 주");
  assert.equal(weekOf(KST("2026-11-29T23:30:00")).key, "2026-11-23", "일요일 밤은 지난 주");
  assert.equal(lessonLabel(KST("2026-12-03T19:00:00").getTime()), "12/3(목) 19:00");
});

test("확정 안 된 것만: 확정 · 취소 · 지움 · 회원 없음 · 아직 안 끝남 · 지난 주는 뺀다", () => {
  const { start } = weekOf(NOW);
  const byInstructor = unsettledByInstructor({
    now: NOW, weekStart: start,
    lessons: [
      lesson("a", { startsAt: KST("2026-12-03T19:00:00") }),
      lesson("b"),
      lesson("done", { status: "completed" }),
      lesson("cancel", { status: "cancelled" }),
      lesson("deleted", { deletedAt: new Date() }),
      lesson("nobody", { clientIds: [] }),
      lesson("tonight", { startsAt: KST("2026-12-04T17:30:00") }),
      lesson("lastweek", { startsAt: KST("2026-11-28T10:00:00") }),
      lesson("lee1", { instructorId: "lee", startsAt: KST("2026-12-02T09:00:00"), endsAt: KST("2026-12-02T10:00:00") }),
    ],
  });
  assert.deepEqual(byInstructor.get("kim").map((item) => item.id), ["b", "a"], "시간순");
  assert.deepEqual(byInstructor.get("lee").map((item) => item.id), ["lee1"]);
});

test("문구: 강사는 자기 날짜 · 시각만, 대표 · 총괄은 강사별 건수 · 푸시에 회원 이름 없음", () => {
  const byInstructor = new Map([
    ["kim", [{ id: "b", startsAt: 1, label: "12/1(화) 10:00" }, { id: "a", startsAt: 2, label: "12/3(목) 19:00" }]],
    ["lee", [{ id: "x", startsAt: 3, label: "12/2(수) 09:00" }]],
  ]);
  const members = [
    { userId: "kim", displayName: "김지나", role: "instructor", status: "active" },
    { userId: "lee", displayName: "이수", role: "instructor", status: "active" },
    { userId: "boss", displayName: "대표", role: "owner", status: "active" },
    { userId: "area", displayName: "총괄", role: "area_manager", status: "active" },
    { userId: "fc", displayName: "FC", role: "manager", status: "active" },
    { userId: "gone", displayName: "퇴사", role: "owner", status: "inactive" },
  ];
  const { instructors, owners } = weeklyUnsettledMessages({ byInstructor, members, weekKey: "2026-11-30" });
  const kim = instructors.find((item) => item.uid === "kim");
  assert.equal(kim.title, "[이번 주 확정 안 된 수업 2건]");
  assert.match(kim.body, /12\/1\(화\) 10:00 · 12\/3\(목\) 19:00/);
  assert.equal(kim.inboxId, "weekly_unsettled_2026-11-30");
  assert.deepEqual(owners.map((item) => item.uid).sort(), ["area", "boss"]);
  assert.equal(owners[0].title, "[이번 주 확정 안 된 수업 · 강사 2명 3건]");
  assert.equal(owners[0].body, "김지나 2건 · 이수 1건");
  assert.deepEqual(weeklyUnsettledMessages({ byInstructor: new Map(), members, weekKey: "k" }), { instructors: [], owners: [] }, "없으면 아무에게도 안 감");
});

function fakeFirestore({ lessons = [], members = [] } = {}) {
  const inbox = new Map();
  const query = (rows) => {
    const filters = [];
    const self = {
      where: (field, op, value) => { filters.push([field, op, value]); return self; },
      get: async () => {
        const millis = (value) => (value instanceof Date ? value.getTime() : value);
        const docs = rows.filter((row) => filters.every(([field, op, value]) => {
          const left = millis(row[field]); const right = millis(value);
          return op === "==" ? left === right : op === ">=" ? left >= right : op === "<" ? left < right : false;
        }));
        return { docs: docs.map((row) => ({ id: row.id, data: () => row })) };
      },
    };
    return self;
  };
  const userDoc = (uid) => ({ collection: () => ({ doc: (id) => ({
    create: async (value) => {
      const key = `${uid}/${id}`;
      if (inbox.has(key)) throw Object.assign(new Error("exists"), { code: 6 });
      inbox.set(key, value);
    },
  }) }) });
  return {
    inbox,
    collection: (name) => {
      if (name === "memberships") return query(members);
      if (name === "users") return { doc: userDoc };
      return { doc: () => ({ collection: () => query(lessons) }) };
    },
  };
}

test("한 센터 실행: 알림함 한 건씩 + 푸시, 다시 돌아도 두 번 안 감", async () => {
  const firestore = fakeFirestore({
    lessons: [lesson("a"), lesson("done", { status: "completed" })],
    members: [
      { organizationId: "org", userId: "kim", displayName: "김지나", role: "instructor", status: "active" },
      { organizationId: "org", userId: "boss", displayName: "대표", role: "owner", status: "active" },
    ],
  });
  const pushes = [];
  const push = async (target) => { pushes.push(target); return { push: "sent" }; };
  const first = await runWeeklyUnsettled(firestore, { organizationId: "org", now: NOW, push });
  assert.equal(first.instructors, 1);
  assert.equal(first.owners, 1);
  assert.equal(firestore.inbox.get("kim/weekly_unsettled_2026-11-30").kind, "weekly_unsettled");
  assert.equal(firestore.inbox.get("boss/weekly_unsettled_summary_2026-11-30").body, "김지나 1건");
  assert.equal(pushes.length, 2);
  assert.doesNotMatch(pushes[0].body, /c1/);
  const again = await runWeeklyUnsettled(firestore, { organizationId: "org", now: NOW, push });
  assert.equal(again.duplicate, 2);
  assert.equal(pushes.length, 2, "두 번째 실행은 푸시 안 함");
});
