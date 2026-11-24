/** Draws the practice failure screen over an already rendered board canvas. */
export function drawPracticeFailureOverlay(canvas: HTMLCanvasElement, reason: string): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.width / ratio;
  const height = canvas.height / ratio;
  context.save();
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.fillStyle = "rgba(8, 10, 14, .66)";
  context.fillRect(0, 0, width, height);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = "#ff858b";
  context.font = "800 26px Inter, ui-sans-serif, system-ui, sans-serif";
  context.fillText("FAILED", width / 2, height / 2 - 22);
  context.fillStyle = "#aab5c4";
  context.font = "600 11px Inter, ui-sans-serif, system-ui, sans-serif";
  context.fillText(reason, width / 2, height / 2 + 6, width - 24);
  context.fillStyle = "#dfe8f2";
  context.font = "700 12px Inter, ui-sans-serif, system-ui, sans-serif";
  context.fillText("Hard drop or Restart to retry", width / 2, height / 2 + 28, width - 24);
  context.restore();
}
