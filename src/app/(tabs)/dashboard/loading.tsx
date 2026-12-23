export default function DashboardLoading() {
  return (
    <div className="page-shell flex flex-col gap-4">
      <h1 className="page-title mb-4">Dashboard</h1>
      <div className="card h-56 animate-pulse" />
      <div className="card h-44 animate-pulse" />
      <div className="card h-72 animate-pulse" />
    </div>
  );
}
