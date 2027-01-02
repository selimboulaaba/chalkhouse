/** The deployed version, for lib/update.ts. Written at build time, so asking for it costs nothing. */
export function GET() {
  return Response.json({ build: process.env.BUILD_ID, version: process.env.APP_VERSION });
}
