import { Icon } from "./Icon";

/** Shown where a contract route is not live on the Python side yet. */
export function ComingOnline({ what, children }: { what: string; children?: React.ReactNode }) {
  return (
    <div className="soon" role="status">
      <Icon name="sparkle" size={28} />
      <p className="h4">{what} is coming online</p>
      <p className="small" style={{ maxWidth: 420 }}>Jia&apos;s server doesn&apos;t offer this step yet. Everything you&apos;ve done so far is kept, so come back in a moment.</p>
      {children}
    </div>
  );
}
