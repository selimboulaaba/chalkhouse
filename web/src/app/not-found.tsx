import Link from "next/link";
import { AppHeader } from "./_components/AppHeader";
import site from "./_components/site.module.css";

export default function NotFound() {
  return (
    <>
      <AppHeader />
      <main className={site.gate}>
        <div className={site.gatePanel}>
          <h1 className={site.gateTitle}>Scratch. That page isn&rsquo;t here.</h1>
          <p className={site.gateText}>The link may be old or mistyped.</p>
          <Link href="/">Back to Chalkhouse</Link>
        </div>
      </main>
    </>
  );
}
