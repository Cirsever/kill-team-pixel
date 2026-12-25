require('./adapter/weapp-bridge.js');

const rootGlobal = typeof GameGlobal !== 'undefined' ? GameGlobal : globalThis;
const bridge = rootGlobal.__KT_WX_MINIGAME_BRIDGE__;

function renderBootDiagnostics(canvas, info) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    return;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }

  const width = canvas.width || info.safeArea.windowWidth || 375;
  const height = canvas.height || info.safeArea.windowHeight || 667;

  ctx.fillStyle = '#14181f';
  ctx.fillRect(0, 0, width, height);

  const cardX = 20;
  const cardY = Math.max(48, info.safeArea.capsuleBottomPx + 24);
  const cardW = Math.max(240, width - 40);
  const cardH = Math.min(340, height - cardY - Math.max(24, info.safeArea.safeBottomPx + 16));

  ctx.fillStyle = '#1b222d';
  ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = '#c8a24a';
  ctx.lineWidth = 2;
  ctx.strokeRect(cardX, cardY, cardW, cardH);

  ctx.fillStyle = '#f2d282';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('Kill Team: Chibi Ops', cardX + 18, cardY + 38);

  ctx.fillStyle = '#dce4f0';
  ctx.font = '14px sans-serif';
  const lines = [
    '微信小游戏适配桥接已就绪 (weapp-bridge)',
    `安全区: top=${info.safeArea.safeTopPx}px bottom=${info.safeArea.safeBottomPx}px`,
    `胶囊避让: right=${info.safeArea.capsulePadRightPx}px`,
    `存储归一化自检: ${info.storageOk ? 'PASS' : 'FALLBACK'}`,
    `WebAudio 上下文: ${info.audioOk ? 'READY' : 'MUTED/UNAVAILABLE'}`,
    `启动房间邀约: ${info.bootRoomCode || '无'}`,
  ];

  lines.forEach((line, idx) => {
    ctx.fillText(line, cardX + 18, cardY + 76 + idx * 28);
  });
}

function bootstrapMiniGame() {
  if (!bridge) {
    return;
  }

  const safeArea = bridge.getSafeAreaMetrics();
  const bootRoomCode = bridge.getBootRoomCode();

  // Verify storage empty-string normalization on boot
  const missingCheck = bridge.storage.getItem('__kt_nonexistent_boot_probe__');
  const storageOk = missingCheck === null;

  const audioCtx = bridge.createWebAudioContext();
  const audioOk = Boolean(audioCtx);

  bridge.registerShareHandler(() => ({
    title: bootRoomCode
      ? `来《杀戮小队：战棋对弈》房间 ${bootRoomCode} 一决胜负！`
      : '《杀戮小队：战棋对弈》— 40K KT3E 战棋对弈',
    query: bootRoomCode ? `room=${bootRoomCode}` : '',
  }));

  const mainCanvas = bridge.createMainCanvas();
  renderBootDiagnostics(mainCanvas, {
    safeArea,
    bootRoomCode,
    storageOk,
    audioOk,
  });
}

bootstrapMiniGame();
