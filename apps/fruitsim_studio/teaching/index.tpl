<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fruitsim · 光谱算法教学实验台</title>
<style>@STYLE@</style>
<header><div class="wrap top">
<nav id="lessonNav" aria-label="教学阶段与课程">
  <button type="button" id="courses" aria-controls="coursePanel" aria-expanded="false">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h2m4 0h10M4 12h2m4 0h10M4 19h2m4 0h10"/></svg>
    <span id="courseStage"></span><strong id="courseName"></strong>
  </button>
  <div id="coursePanel"></div>
</nav>
<div class="topright"><button class="flat" id="info" aria-label="数据与操作说明"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.4"/><path d="M9 9a3 3 0 1 1 4 2.8q-1 .5-1 2.2M12 17v.1"/></svg></button></div>
</div></header>
<main class="wrap">
 <div class="head"><div><div class="hero"><h1 id="title"></h1><span id="badge" class="chip"></span><button id="lineage">计算流程 ↗</button></div><div id="context"></div></div>
 <div class="row" id="samples"><span id="sLabel">样本</span><button class="square" id="prevS" aria-label="上一个样本">‹</button><select id="sample" aria-label="选择样本"></select><button class="square" id="nextS" aria-label="下一个样本">›</button></div>
 <div class="row" id="choose"><button id="list">查看每轮数据</button><button class="green" id="export">导出筛选记录 ↓</button></div></div>
 <div id="trial" hidden><span id="trialNote"></span><button class="green" id="confirmFlow">锁定流程并揭示</button><button id="lecture">进入讲解回放</button><button id="restart">重新盲选</button></div>
 <div class="layout">
 <section class="panel player">
 <div class="stage">
 <div class="spread stagebar"><h2 id="yTitle"></h2><div class="row"><button id="mode"></button><button id="expand" aria-label="放大演示" title="放大演示"><svg viewBox="0 0 24 24"><path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6"/></svg></button></div></div>
 <div id="legend"></div>
 <canvas id="plot" role="img" aria-label="动态光谱图，点击或拖动选择波长"></canvas>
 <div class="formula-strip">
   <div id="general"></div><div id="worked"></div>
   <button id="derivation" aria-haspopup="dialog">公式推导 <span aria-hidden="true">↗</span></button>
 </div>
 </div>
 <div class="controller">
 <div id="chapters"></div>
 <input type="range" id="time" min="0" step="0.01" value="0" aria-label="演示进度">
 <div class="transport">
 <div class="row"><button id="replay" title="从头播放" aria-label="从头播放" class="flat"><svg viewBox="0 0 24 24"><path d="M4 5v6h6 M4 11a8.5 8.5 0 1 1 2 7"/></svg></button><span id="clock"></span></div>
 <div class="row ctr"><button class="flat" id="prev" title="上一步" aria-label="上一步"><svg viewBox="0 0 24 24"><path d="M5 5v14M19 5 9 12l10 7z" fill="currentColor"/></svg></button>
 <button id="play" class="green"></button>
 <button class="flat" id="next" title="下一步" aria-label="下一步"><svg viewBox="0 0 24 24"><path d="M19 5v14M5 5l10 7-10 7z" fill="currentColor"/></svg></button></div>
 <div class="row settings"><label><input id="autoStop" type="checkbox">逐步停顿</label><select id="speed" aria-label="播放速度"><option value=".5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></div></div>
 </div></section>
 <aside class="panel">
 <section class="explain"><div class="spread"><span id="number"></span><span id="part"></span></div><h2 id="phase" aria-live="polite"></h2><p id="story"></p>
 <div id="formula"></div><div id="stats"></div></section>
 <section class="probe"><div class="spread"><h2 id="probeTitle">波长探针</h2><span class="row"><button class="square" id="left" aria-label="前一个波长">‹</button><b id="nm"></b><button class="square" id="right" aria-label="后一个波长">›</button></span></div>
 <input type="range" id="wave" min="0" max="50" step="1" aria-label="选择波长">
 <div id="numbers"></div></section>
 <section class="tip"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v6m0-10v.2"/></svg><p id="hint"></p></section>
 </aside>
 <section class="panel lower"><div class="spread"><h2 id="lowerTitle"></h2><span id="lowerNote"></span></div><div id="extra"></div></section>
 </div>
</main>
<dialog id="modal" aria-labelledby="subject"><div class="spread"><h2 id="subject"></h2><button class="flat" id="dismiss" aria-label="关闭">✕</button></div><div id="details"></div></dialog>
<script>const D=@DATA@;
@SCRIPTS@</script></html>
