"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { LINK_STATUS, createMemberLinkService, eligibleAfterUnlink } = require("../src/member-link");
const { reopenRejectedLinks } = require("../src/member-relink");

/* 2026-11-29 대표(장유 팀장 카톡): "회원님 로그인이 안 되고 이렇게 된다 -- 필라티쳐에서 삭제된 회원, 앞전에 한 번 수정
   요청 했던 분". 11-19 같은 사람이 두 벌이었다 -- 보니따 계정은 빈 보관 회원에 이어져 있었고, 그것을 지우고 번호를
   쓰는 쪽 회원으로 옮겼다. 지울 때 연결이 rejected 가 됐고, 보니따는 rejected 를 다시 묻지 않아 영영 막혔다. */

let phoneFromToken;
test.before(async () => {
  ({ phoneFromVerifiedToken: phoneFromToken } = await import("../shared/phone.mjs"));
});

const MEMBER = "uid-member";
const ORG = "center-a";
const PHONE = "01012345678";
const row = (overrides) => ({ organizationId: ORG, locationId: "loc-1", status: "active", userId: "", phone: PHONE, ...overrides });

function service({ roster, existing, ownerUnlinked = [] }) {
  const writes = [];
  const svc = createMemberLinkService({
    listOrganizationIds: async () => [ORG],
    findClientsByPhone: async () => roster,
    readClient: async (organizationId, clientId) => roster.find((item) => item.clientId === clientId) || null,
    readLink: async () => existing,
    listOwnerUnlinkedClientIds: async () => ownerUnlinked,
    readMembership: async () => null,
    writeLink: async (input) => { writes.push(input); },
    removeLink: async () => {},
    listLinksByStatus: async () => [],
    ensureMemberView: async () => ({ outcome: "written" }),
    phoneFromToken,
    now: () => new Date("2026-11-29T06:20:00Z"),
  });
  return { svc, writes };
}
const call = { auth: { uid: MEMBER, token: { phone_number: "+821012345678" } } };
const rejected = { status: "rejected", links: [], unlinkedAt: new Date("2026-11-19T00:00:00Z") };

test("지운 쪽에 이어져 있던 계정 -- 번호를 옮긴 오래된 회원 문서로 다시 묻는 순간 이어진다", async () => {
  const { svc } = service({ roster: [row({ clientId: "active-client", createdAt: new Date("2026-03-01T00:00:00Z") })], existing: rejected });
  const result = await svc.linkForCaller(call);
  assert.equal(result.status, LINK_STATUS.LINKED);
  assert.deepEqual(result.links.map((link) => link.clientId), ["active-client"]);
});

test("아직 맞는 회원 문서가 없으면 '등록된 번호를 찾지 못했어요' -- 회원이 할 일을 말하는 화면", async () => {
  const { svc } = service({ roster: [], existing: rejected });
  assert.equal((await svc.linkForCaller(call)).status, LINK_STATUS.NOT_FOUND);
});

test("대표가 직접 끊은 회원 문서는 다시 잇지 않는다 -- 새 기록 · 옛 감사 기록 둘 다", async () => {
  const wrong = [row({ clientId: "wrong-client" })];
  const listed = service({ roster: wrong, existing: { ...rejected, ownerUnlinkedClientIds: ["wrong-client"] } });
  assert.equal((await listed.svc.linkForCaller(call)).status, LINK_STATUS.NOT_FOUND);
  const legacy = service({ roster: wrong, existing: rejected, ownerUnlinked: ["wrong-client"] });
  assert.equal((await legacy.svc.linkForCaller(call)).status, LINK_STATUS.NOT_FOUND);
  // not_found 로 바뀐 뒤에도 막는다 (unlinkedAt 이 남아 있다)
  const later = service({ roster: wrong, existing: { ...rejected, status: "not_found" }, ownerUnlinked: ["wrong-client"] });
  assert.equal((await later.svc.linkForCaller(call)).status, LINK_STATUS.NOT_FOUND);
});

test("끊긴 적 없는 계정은 예전 그대로", () => {
  const candidates = [row({ clientId: "a" })];
  assert.deepEqual(eligibleAfterUnlink(candidates, []), candidates);
  assert.deepEqual(eligibleAfterUnlink(candidates, undefined), candidates);
  assert.deepEqual(eligibleAfterUnlink(candidates, ["b"]), candidates);
});

/* ── 깔린 앱(1.1.7)도 풀리게: 센터가 그 번호의 회원 문서를 만들거나 고치면 rejected → not_found ── */
function linksWorld(docs) {
  const store = new Map(Object.entries(docs));
  return {
    store,
    collection: () => {
      const filters = [];
      const query = {
        where: (field, _op, value) => { filters.push([field, value]); return query; },
        get: async () => {
          const hits = [...store.entries()].filter(([, data]) => filters.every(([field, value]) => data[field] === value));
          return { empty: !hits.length, size: hits.length, docs: hits.map(([id, data]) => ({ ref: id, data: () => data })) };
        },
      };
      return query;
    },
    batch: () => {
      const pending = [];
      return { set: (ref, value) => pending.push([ref, value]), commit: async () => pending.forEach(([ref, value]) => store.set(ref, { ...store.get(ref), ...value })) };
    },
  };
}

test("그 번호의 rejected 연결만 not_found 로 -- 깔린 보니따가 열 때 다시 묻는다", async () => {
  const world = linksWorld({
    a: { phone: PHONE, status: "rejected" },
    c: { phone: PHONE, status: "linked" },
    d: { phone: "01099998888", status: "rejected" },
  });
  const result = await reopenRejectedLinks(world, { phone: PHONE, at: new Date("2026-11-29T07:00:00Z") });
  assert.equal(result.reopened, 1);
  assert.equal(world.store.get("a").status, "not_found");
  assert.equal(world.store.get("c").status, "linked");
  assert.equal(world.store.get("d").status, "rejected");
});

test("이미 이어진 회원 문서 · 번호 없음은 건드리지 않고, 실패해도 던지지 않는다", async () => {
  const world = linksWorld({ a: { phone: PHONE, status: "rejected" } });
  assert.equal((await reopenRejectedLinks(world, { phone: PHONE, clientUserId: "uid-x" })).reopened, 0);
  assert.equal((await reopenRejectedLinks(world, { phone: "" })).reopened, 0);
  const broken = { collection: () => ({ where() { return this; }, get: async () => { throw Object.assign(new Error("down"), { code: "unavailable" }); } }) };
  assert.deepEqual(await reopenRejectedLinks(broken, { phone: PHONE }), { reopened: 0, errorCode: "unavailable" });
});
