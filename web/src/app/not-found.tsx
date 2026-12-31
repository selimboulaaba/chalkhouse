import { BallFace, LinkButton } from "@/ui";
import { AppHeader } from "./_components/AppHeader";
import site from "./_components/site.module.css";

export default function NotFound() {
  return (
    <>
      <AppHeader />
      <main className={site.gate}>
        <div className={site.gatePanel}>
          <svg viewBox="-57 -57 114 114" width="132" height="132" aria-hidden="true">
            <BallFace n={0} />
            <circle cx="0" cy="-26" r="6" fill="#ff5a43" />
          </svg>
          <h1 className={site.gateTitle}>Scratch. That page isn&rsquo;t here.</h1>
          <p className={site.gateText}>The link may be old or mistyped.</p>
          <LinkButton href="/" size="lg">
            Back to Chalkhouse
          </LinkButton>
        </div>
      </main>
    </>
  );
}
