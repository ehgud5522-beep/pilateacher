/* 지렁이 로딩 (2026-12-06 대표 "지렁이가 옆으로 가는 로딩으로, 핫핑크색으로").
   얇은 막대 위를 핫핑크 토막이 늘었다 줄며 왼쪽에서 오른쪽으로 기어간다. "불러오는 중 · 읽는 중" 글자 위에 선다.
   움직임은 loading-ring.css (움직임 줄이기 기기에서도 느리게 움직인다 -- 꾸밈이 아니라 "불러오는 중" 표시). */
export default function LoadingWorm({ width = 120, label = "", className = "" }) {
  return (
    <span className={`pt-worm ${className}`} role={label ? "status" : undefined} aria-label={label || undefined}
      aria-hidden={label ? undefined : "true"} style={{ width }} data-loading-worm>
      <span className="pt-worm-bar" />
    </span>
  );
}
