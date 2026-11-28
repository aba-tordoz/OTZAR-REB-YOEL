/**
 * Vercel Serverless health endpoint & starter API route for future backend upgrades
 * (e.g., server-side feedback/archive submission, live source sync, dynamic OG previews).
 */
module.exports = (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.status(200).json({
    ok: true,
    service: "otzar-reb-yoel",
    platform: "vercel",
    timestamp: new Date().toISOString(),
  });
};
