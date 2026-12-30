export default function Loading() {
  return (
    <div className="member-stage">
      <div className="member-frame" style={{ padding: 24 }}>
        <div role="status" aria-label="화면 준비 중" className="member-card member-loading-skeleton" />
      </div>
    </div>
  );
}
