import { Icon } from "./Icon";

/** Shown where a contract route is not live on the Python side yet. */
export function ComingOnline({ what, children }: { what: string; children?: React.ReactNode }) {
  return (
    <div className="soon" role="status">
      <Icon name="sparkle" size={28} />
      <p className="h4">{what} is coming online</p>
      <p className="small" style={{ maxWidth: 420 }}>Not available yet. Your work is kept; try again in a moment.</p>
      {children}
    </div>
  );
}
