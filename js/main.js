// Raidscape scaffold: animated backdrop. The local AI replaces this with the real game.
(function () {
  var cv = document.getElementById('game'), cx = cv.getContext('2d'), W = 0, H = 0, t = 0;
  function resize() { var d = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); }
  addEventListener('resize', resize); resize();
  function frame() {
    t += 0.016; cx.fillStyle = '#0b0f14'; cx.fillRect(0, 0, W, H);
    cx.strokeStyle = 'rgba(80,110,140,0.12)'; cx.lineWidth = 1;
    var g = 48, ox = (t * 12) % g, oy = (t * 7) % g;
    for (var x = -g + ox; x < W; x += g) { cx.beginPath(); cx.moveTo(x, 0); cx.lineTo(x, H); cx.stroke(); }
    for (var y = -g + oy; y < H; y += g) { cx.beginPath(); cx.moveTo(0, y); cx.lineTo(W, y); cx.stroke(); }
    var r = (t * 120) % Math.max(W, H); cx.strokeStyle = 'rgba(255,138,61,' + (0.35 * (1 - r / Math.max(W, H))) + ')'; cx.lineWidth = 2;
    cx.beginPath(); cx.arc(W / 2, H / 2, r, 0, Math.PI * 2); cx.stroke();
    requestAnimationFrame(frame);
  }
  frame();
  window.__game = { screen: 'title' };
  document.getElementById('deploy').addEventListener('click', function () { window.__game.screen = 'raid-placeholder'; });
})();
