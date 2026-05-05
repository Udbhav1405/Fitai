function setFeature(i) {
  document.querySelectorAll('.feature-item').forEach((el,j) => el.classList.toggle('active', i===j));
  ['fp-0','fp-1','fp-2','fp-3'].forEach((id,j) => {
    const el = document.getElementById(id);
    if(el) el.classList.toggle('active', i===j);
  });
}

// NAV: hide on scroll down, show on scroll up, compact when scrolled
let lastScrollY = 0;
window.addEventListener('scroll', () => {
  const nav = document.getElementById('main-nav');
  const y = window.scrollY;
  if(y > lastScrollY && y > 80) {
    nav.classList.add('nav-hidden');
  } else {
    nav.classList.remove('nav-hidden');
  }
  nav.classList.toggle('nav-compact', y > 40);
  lastScrollY = y;
}, { passive:true });

function toggleMobileMenu() {
  const menu = document.getElementById('mobile-menu');
  const toggle = document.getElementById('nav-toggle');
  menu.classList.toggle('open');
  toggle.classList.toggle('open');
  document.body.style.overflow = menu.classList.contains('open') ? 'hidden' : '';
}

const revealObs = new IntersectionObserver(entries => {
  entries.forEach(e => { if(e.isIntersecting) e.target.classList.add('visible'); });
}, { threshold:0.08 });
document.querySelectorAll('.reveal').forEach(el => {
  el.classList.add('will-animate');
  revealObs.observe(el);
});

// ============================================================
// APP STATE
// ============================================================
let appState = { workouts:[], goals:[], chatHistory:[], currentExercise:'pushup', totalCameraReps:0 };
let volChart = null;

async function loadState() {
  try {
    const raw = localStorage.getItem('fitai-state');
    if(raw) { appState = {...appState, ...JSON.parse(raw)}; refreshAll(); }
  } catch(e) { console.warn('Could not load state:', e); }
}
async function saveState() {
  try { localStorage.setItem('fitai-state', JSON.stringify(appState)); } catch(e) { console.warn('Could not save state:', e); }
}

function appTab(name) {
  const map = ['camera','log','history','goals'];
  document.querySelectorAll('.app-tab').forEach((t,i) => t.classList.toggle('active', map[i]===name));
  document.querySelectorAll('.app-panel').forEach(p => p.classList.remove('active'));
  document.getElementById('ap-'+name).classList.add('active');
  if(name==='history') renderChart();
}

// ============================================================
// EXERCISE INFO DATA
// ============================================================
const EXERCISE_INFO = {
  pushup: {
    name: 'Push-ups',
    how: 'Start in plank position, hands shoulder-width apart. Lower your chest to the floor keeping elbows at ~45°, then push back up to full arm extension.',
    benefits: ['Chest strength','Triceps','Core stability','Shoulder health','No equipment']
  },
  squat: {
    name: 'Squats',
    how: 'Stand feet shoulder-width apart, toes slightly out. Push hips back and bend knees until thighs are parallel to the floor, then drive through heels to stand.',
    benefits: ['Quad strength','Glutes & hamstrings','Knee stability','Functional mobility','Burns calories']
  },
  bicep_curl: {
    name: 'Bicep Curls',
    how: 'Stand with arms fully extended, palms forward. Curl your hands toward your shoulders by contracting the biceps, then slowly lower back down.',
    benefits: ['Bicep size','Elbow flexor strength','Grip strength','Forearm tone','Upper body balance']
  },
  situp: {
    name: 'Sit-ups',
    how: 'Lie on your back, knees bent, feet flat. Place hands behind your head. Engage your core and lift your torso until your chest meets your knees, then lower slowly.',
    benefits: ['Core strength','Hip flexor endurance','Spinal flexibility','Posture improvement','Ab definition']
  },
  lateral_raise: {
    name: 'Lateral Raises',
    how: 'Stand with arms at sides, slight elbow bend. Raise both arms out to the sides until they reach shoulder height, then lower with control.',
    benefits: ['Shoulder width','Deltoid isolation','Shoulder joint health','Upper body aesthetics','Posture']
  },
  overhead_press: {
    name: 'Overhead Press',
    how: 'Start with arms at shoulder height, elbows bent. Press both arms straight overhead until fully extended, then lower back to start.',
    benefits: ['Shoulder power','Tricep strength','Core bracing','Upper body push','Athletic performance']
  },
  shoulder_press: {
    name: 'Shoulder Press',
    how: 'Hold weights at shoulder height, palms forward, elbows at 90°. Press straight up until arms are fully extended overhead, then lower with control back to shoulder height.',
    benefits: ['Deltoid strength','Tricep activation','Upper body power','Muscle mass','Posture support']
  },
  side_raise: {
    name: 'Side Raises',
    how: 'Stand with arms at your sides, slight bend in elbows. Raise both arms out laterally until they reach shoulder height, pause briefly, then lower slowly back down.',
    benefits: ['Lateral deltoid isolation','Shoulder width','Shoulder joint health','Upper body aesthetics','Posture improvement']
  },
  leg_raise: {
    name: 'Leg Raises',
    how: 'Lie flat on your back, legs straight. Keep lower back pressed into the floor as you raise both legs to 90°, then slowly lower without touching the ground.',
    benefits: ['Lower ab strength','Hip flexor power','Core endurance','Lower back health','Flat stomach']
  },
  knee_raise: {
    name: 'Knee Raises',
    how: 'Hang from a bar or sit at the edge of a bench. Drive both knees up toward your chest by contracting your abs, then lower under control.',
    benefits: ['Core activation','Hip flexor strength','Abs & obliques','Posture support','Beginner-friendly']
  },
  pullup: {
    name: 'Pull-ups',
    how: 'Hang from a bar with palms facing away, arms fully extended. Pull your chest toward the bar by driving elbows down, then lower slowly back to full hang.',
    benefits: ['Back width','Bicep strength','Grip strength','Upper body pulling','Relative strength']
  },
  crunch: {
    name: 'Crunches',
    how: 'Lie on your back, knees bent. Cross arms over chest or fingertips behind ears. Curl your shoulders off the floor by contracting abs only — do not pull your neck.',
    benefits: ['Upper ab isolation','Core activation','Low impact','Spine-friendly','Quick to perform']
  }
};

function updateExerciseInfo(key) {
  const info = EXERCISE_INFO[key] || EXERCISE_INFO.pushup;
  document.getElementById('info-title').textContent = info.name;
  document.getElementById('info-how').textContent = info.how;
  document.getElementById('info-benefits').innerHTML = info.benefits
    .map(b => `<span style="font-size:0.7rem;background:rgba(181,242,58,0.08);border:1px solid rgba(181,242,58,0.2);color:var(--green);padding:2px 8px;border-radius:99px;white-space:nowrap;">${b}</span>`)
    .join('');
}

// ============================================================
// POSE DETECTION ENGINE
// ============================================================
let pose = null, camUtil = null, videoEl, canvas, ctx;
let showSkeleton = true, showAngles = true, mirrorMode = true;
let repCount = 0, lastRepTime = 0;
let phaseUp = false, phaseDown = false;
let legStages = {left:{up:false,down:false}, right:{up:false,down:false}};

// ── MediaPipe landmark indices ────────────────────────────────
//  11=Lshoulder 12=Rshoulder  13=Lelbow 14=Relbow
//  15=Lwrist    16=Rwrist     23=Lhip   24=Rhip
//  25=Lknee     26=Rknee      27=Lankle 28=Rankle

// ── Exercise configs ──────────────────────────────────────────
// trackPt  : landmark index whose Y (or angle) is the primary signal
// axis     : 'y' = track vertical position of trackPt,
//            'angle' = track joint angle (fallback for complex moves)
// up / down: normalised thresholds (for axis:'y', fraction of body height;
//            for axis:'angle', degrees).
// posCheck : function(lms) => bool — lightweight check that the person
//            is in the right gross body position (standing/lying/etc.)
//            Returns true = correct position, counting allowed.
// leg      : true if both legs tracked separately

function bodyH(lms) {
  // Approximate body height in normalised coords (shoulder-to-hip distance × scale)
  const sY = (lms[11].y + lms[12].y) / 2;
  const hY = (lms[23].y + lms[24].y) / 2;
  return Math.abs(hY - sY) || 0.3; // fallback so we never divide by zero
}

// Shared position checkers
const isUpright  = lms => (lms[11].y + lms[12].y)/2 < (lms[23].y + lms[24].y)/2 - 0.05;
const isLying    = lms => Math.abs((lms[11].y+lms[12].y)/2 - (lms[23].y+lms[24].y)/2) < 0.35;
const isHanging  = lms => (lms[15].y + lms[16].y)/2 < (lms[11].y + lms[12].y)/2; // wrists above shoulders

const EXERCISES = {
  // ── PUSH-UP ── track wrist Y: wrists drop (higher Y) on down, rise on up
  pushup: {
    trackPts: [15, 16],   // L+R wrist
    axis: 'y',
    // Relative to shoulder Y: wrist drops ~0.1 body-height on down stroke
    down: +0.08,   // wristY - shoulderY > +0.08  → bottom of push-up
    up:   -0.05,   // wristY - shoulderY < -0.05  → top of push-up (arms extended, wrist near shoulder level)
    posCheck: isLying,
    leg: false,
  },

  // ── SQUAT ── track hip Y: hips drop (higher Y) on squat, rise on stand
  squat: {
    trackPts: [23, 24],   // L+R hip
    axis: 'y',
    // Relative to shoulder Y
    down: +0.20,  // hips dropped ~20% body-height below start → squat
    up:   +0.05,  // hips near top → standing
    posCheck: isUpright,
    leg: false,
  },

  // ── BICEP CURL ── track wrist Y relative to shoulder: curl = wrist rises above shoulder
  bicep_curl: {
    trackPts: [15, 16],
    axis: 'y',
    down: +0.15,  // wrist below shoulder (arms extended down)
    up:   -0.10,  // wrist above shoulder level (curled up)
    posCheck: isUpright,
    leg: false,
  },

  // ── SIT-UP ── track shoulder Y: rises (smaller Y) when sitting up
  situp: {
    trackPts: [11, 12],
    axis: 'y',
    down: null,    // handled specially: sitting up means shoulder Y decreases
    up:   null,
    posCheck: isLying,
    leg: false,
    custom: true,  // use angle fallback
    left:[11,13,15], right:[12,14,16], angleUp:120, angleDown:55,
  },

  // ── LATERAL RAISE ── track elbow Y: elbows rise to shoulder height
  lateral_raise: {
    trackPts: [13, 14],   // L+R elbow
    axis: 'y',
    down: +0.10,  // elbows below shoulders
    up:   -0.02,  // elbows at or above shoulder height
    posCheck: isUpright,
    leg: false,
  },

  // ── SIDE RAISE ── same as lateral raise
  side_raise: {
    trackPts: [13, 14],
    axis: 'y',
    down: +0.10,
    up:   -0.02,
    posCheck: isUpright,
    leg: false,
  },

  // ── OVERHEAD PRESS / SHOULDER PRESS ── track wrist Y: wrists press overhead
  overhead_press: {
    trackPts: [15, 16],
    axis: 'y',
    down: +0.05,  // wrists at or below shoulder level (start position)
    up:   -0.18,  // wrists well above head
    posCheck: isUpright,
    leg: false,
  },

  shoulder_press: {
    trackPts: [15, 16],
    axis: 'y',
    down: +0.05,
    up:   -0.18,
    posCheck: isUpright,
    leg: false,
  },

  // ── CRUNCH ── angle-based (shallow range)
  crunch: {
    custom: true,
    left:[11,13,15], right:[12,14,16], angleUp:115, angleDown:55,
    posCheck: isLying,
    leg: false,
  },

  // ── LEG RAISE ── track ankle Y relative to hip: ankles rise when legs go up
  leg_raise: {
    trackPts: [27, 28],   // L+R ankle
    axis: 'y',
    down: +0.25,   // ankles well below hips (legs flat)
    up:   -0.05,   // ankles near or above hip height
    posCheck: isLying,
    leg: false,    // treat as single signal (both ankles averaged)
  },

  // ── KNEE RAISE ── track knee Y: knees rise toward chest
  knee_raise: {
    trackPts: [25, 26],
    axis: 'y',
    down: +0.15,   // knees hanging below hips
    up:   -0.05,   // knees at hip level or above
    posCheck: isUpright,
    leg: false,
  },

  // ── PULL-UP ── track shoulder Y: body rises (shoulder Y decreases)
  pullup: {
    trackPts: [11, 12],
    axis: 'y',
    down: null, up: null,
    posCheck: isHanging,
    leg: false,
    custom: true,
    left:[11,13,15], right:[12,14,16], angleUp:150, angleDown:60,
  },
};

function getAngle(lms, i0, i1, i2) {
  const a = lms[i0], b = lms[i1], c = lms[i2];
  if(!a || !b || !c) return null;
  const ax = a.x-b.x, ay = a.y-b.y, cx = c.x-b.x, cy = c.y-b.y;
  const dot = ax*cx+ay*cy, na = Math.sqrt(ax*ax+ay*ay), nc = Math.sqrt(cx*cx+cy*cy);
  if(na===0||nc===0) return null;
  return Math.round(Math.acos(Math.max(-1,Math.min(1,dot/(na*nc))))*180/Math.PI);
}

function onPoseResults(results) {
  if(!canvas || !ctx) return;
  canvas.width = videoEl.videoWidth || 640;
  canvas.height = videoEl.videoHeight || 480;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if(mirrorMode) {
    ctx.save();
    ctx.scale(-1,1);
    ctx.translate(-canvas.width,0);
  }

  if(results.poseLandmarks) {
    const lms = results.poseLandmarks;

    if(showSkeleton) {
      if(typeof POSE_CONNECTIONS !== 'undefined')
        drawConnectors(ctx, lms, POSE_CONNECTIONS, {color:'rgba(181,242,58,0.6)', lineWidth:2});
      if(typeof drawLandmarks !== 'undefined')
        drawLandmarks(ctx, lms, {color:'#b5f23a', lineWidth:1, radius:3});
    }

    const cfg = EXERCISES[appState.currentExercise] || EXERCISES.pushup;

    // ── Position check ────────────────────────────────────────
    const positionValid = cfg.posCheck ? cfg.posCheck(lms) : true;

    // ── Compute the primary signal value ─────────────────────
    // For 'y' axis: signal = trackPt Y minus shoulder Y (relative position)
    // For 'custom': signal = averaged joint angle
    let signal = null;
    let la = null, ra = null;

    if(cfg.custom) {
      la = getAngle(lms, ...cfg.left);
      ra = getAngle(lms, ...cfg.right);
      if(la !== null && ra !== null) signal = Math.round((la+ra)/2);
    } else {
      // Average the tracked-point Y values, expressed relative to shoulder Y
      const sY = (lms[11].y + lms[12].y) / 2;
      const pts = cfg.trackPts.map(i => lms[i]).filter(Boolean);
      if(pts.length > 0) {
        const ptY = pts.reduce((s,p) => s + p.y, 0) / pts.length;
        signal = ptY - sY;   // negative = above shoulders, positive = below
        la = ra = Math.round(signal * 1000) / 10; // display as number
      }
    }

    // ── Update angle display ──────────────────────────────────
    if(cfg.custom) {
      document.getElementById('angle-left').textContent  = la !== null ? la+'°' : '—';
      document.getElementById('angle-right').textContent = ra !== null ? ra+'°' : '—';
      document.getElementById('angle-avg').textContent   = signal !== null ? signal+'°' : '—';
    } else {
      // Show the relative position as a descriptive label instead of angle
      document.getElementById('angle-left').textContent  = signal !== null ? signal.toFixed(2) : '—';
      document.getElementById('angle-right').textContent = '—';
      document.getElementById('angle-avg').textContent   = signal !== null ? signal.toFixed(2) : '—';
    }

    // ── Draw signal on canvas ─────────────────────────────────
    if(showAngles && signal !== null) {
      const refIdx = cfg.custom ? cfg.left[1] : (cfg.trackPts ? cfg.trackPts[0] : 11);
      const mid = lms[refIdx];
      if(mid) {
        ctx.save();
        ctx.font = 'bold 14px DM Mono, monospace';
        ctx.fillStyle = positionValid ? '#b5f23a' : '#f2a63a';
        ctx.fillText(
          cfg.custom ? signal+'°' : (positionValid ? '✓ IN POSITION' : ''),
          mid.x*canvas.width+10, mid.y*canvas.height
        );
        ctx.restore();
      }
    }

    // ── Rep counting ──────────────────────────────────────────
    // Only accumulate and count when person is in correct position
    if(signal !== null && positionValid) {
      const now = Date.now();

      if(cfg.custom) {
        // Angle-based (sit-up, crunch, pull-up)
        if(signal > cfg.angleUp)   phaseUp   = true;
        if(signal < cfg.angleDown) phaseDown  = true;
        if(phaseUp && phaseDown && signal > cfg.angleUp && now - lastRepTime > 800) {
          repCount++; lastRepTime = now;
          phaseUp = false; phaseDown = false;
        }
      } else {
        // Movement-based: signal = (trackPt Y) - (shoulder Y)
        // "down" = signal > cfg.down (body part is below shoulder baseline)
        // "up"   = signal < cfg.up   (body part is above/at shoulder baseline)
        if(signal > cfg.down) phaseDown = true;
        if(signal < cfg.up)   phaseUp   = true;
        if(phaseDown && phaseUp && signal < cfg.up && now - lastRepTime > 800) {
          repCount++; lastRepTime = now;
          phaseDown = false; phaseUp = false;
        }
      }
    }

    // Reset phases when out of position for > 3 s
    if(!positionValid) {
      if(!window._invalidSince) window._invalidSince = Date.now();
      if(Date.now() - window._invalidSince > 3000) {
        phaseUp = false; phaseDown = false;
        legStages = {left:{up:false,down:false}, right:{up:false,down:false}};
      }
    } else {
      window._invalidSince = 0;
    }

    // ── Stage label ───────────────────────────────────────────
    let stageLabel;
    if(!positionValid) {
      stageLabel = '⚠ GET INTO POSITION';
    } else if(signal === null) {
      stageLabel = '— DETECTING…';
    } else if(cfg.custom) {
      if(signal < cfg.angleDown) stageLabel = '▼ CONTRACT';
      else if(signal > cfg.angleUp) stageLabel = '▲ EXTEND';
      else stageLabel = '↕ MID-RANGE';
    } else {
      if(signal > cfg.down) stageLabel = '▼ DOWN';
      else if(signal < cfg.up) stageLabel = '▲ UP';
      else stageLabel = '↕ MID';
    }

    document.getElementById('rep-count').textContent = repCount;
    document.getElementById('rep-stage').textContent = stageLabel;
    document.getElementById('ai-reps').textContent = repCount;
  }

  if(mirrorMode) ctx.restore();
}

let cameraActive = false;

async function startCamera() {
  videoEl = document.getElementById('video-el');
  canvas  = document.getElementById('pose-canvas');
  ctx     = canvas.getContext('2d');

  pose = new Pose({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${f}` });
  pose.setOptions({ modelComplexity:1, smoothLandmarks:true, enableSegmentation:false, minDetectionConfidence:0.5, minTrackingConfidence:0.5 });
  pose.onResults(onPoseResults);

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video:{ width:640, height:480, facingMode:'user' } });
    videoEl.srcObject = stream;
    videoEl.onloadedmetadata = () => {
      document.getElementById('cam-overlay').classList.add('hidden');
      const status = document.getElementById('cam-status');
      status.className = 'status-badge on';
      status.innerHTML = '<span class="status-dot pulse"></span>Live';
      cameraActive = true;
      const btn = document.getElementById('btn-camera-toggle');
      btn.textContent = '📷 Camera ON';
      btn.style.borderColor = 'rgba(181,242,58,0.5)';
      btn.style.color = 'var(--green)';

      camUtil = new Camera(videoEl, {
        onFrame: async () => { await pose.send({ image: videoEl }); },
        width:640, height:480
      });
      camUtil.start();
    };
  } catch(err) {
    alert('Camera access denied. Please allow camera permissions and try again.');
  }
}

function stopCamera() {
  if(camUtil) { try { camUtil.stop(); } catch(e){} camUtil = null; }
  if(videoEl && videoEl.srcObject) {
    videoEl.srcObject.getTracks().forEach(t => t.stop());
    videoEl.srcObject = null;
  }
  if(ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
  cameraActive = false;
  document.getElementById('cam-overlay').classList.remove('hidden');
  const status = document.getElementById('cam-status');
  status.className = 'status-badge off';
  status.innerHTML = '<span class="status-dot"></span>Inactive';
  const btn = document.getElementById('btn-camera-toggle');
  btn.textContent = '📷 Camera OFF';
  btn.style.borderColor = 'var(--gray-border)';
  btn.style.color = 'var(--text-muted)';
}

function toggleCamera() {
  if(cameraActive) { stopCamera(); } else { startCamera(); }
}

function toggleSkeleton() {
  showSkeleton = !showSkeleton;
  const btn = document.getElementById('btn-skeleton');
  btn.textContent = showSkeleton ? '🦴 Skeleton ON' : '🦴 Skeleton OFF';
  btn.classList.toggle('active', showSkeleton);
}
function toggleAngles() {
  showAngles = !showAngles;
  const btn = document.getElementById('btn-angles');
  btn.textContent = showAngles ? '📐 Angles ON' : '📐 Angles OFF';
  btn.classList.toggle('active', showAngles);
}
function toggleMirror() {
  mirrorMode = !mirrorMode;
  const btn = document.getElementById('btn-mirror');
  btn.classList.toggle('active', mirrorMode);
  document.getElementById('video-el').style.transform = mirrorMode ? 'scaleX(-1)' : 'none';
}
function resetCounter() {
  repCount=0; phaseUp=false; phaseDown=false;
  legStages={left:{up:false,down:false}, right:{up:false,down:false}};
  document.getElementById('rep-count').textContent='0';
  document.getElementById('rep-stage').textContent='—';
}
function changeExercise() {
  appState.currentExercise = document.getElementById('exercise-select').value;
  document.getElementById('ai-ex').textContent = document.getElementById('exercise-select').options[document.getElementById('exercise-select').selectedIndex].text;
  updateExerciseInfo(appState.currentExercise);
  resetCounter();
}
function saveSession() {
  if(repCount===0) { alert('Do some reps first!'); return; }
  const ex = document.getElementById('exercise-select').options[document.getElementById('exercise-select').selectedIndex].text;
  appState.workouts.push({ date:new Date().toISOString(), summary:`${repCount} reps of ${ex}`, exercises:[ex], totalReps:repCount });
  saveState(); refreshAll();
  alert(`✅ Session saved! ${repCount} reps of ${ex}`);
  resetCounter();
}

// ============================================================
// AI COACH — uses built-in  API, no API key required
// ============================================================
async function callClaude(messages, sys) {
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 1000,
        system: sys,
        messages
      })
    });
    const d = await r.json();
    if(d.error) return '❌ Error: ' + (d.error.message || JSON.stringify(d.error));
    return d.content?.map(b => b.text || '').join('') || 'Something went wrong.';
  } catch(e) { return '❌ Network error: ' + e.message; }
}

function appendMsg(areaId, role, text) {
  const area = document.getElementById(areaId);
  const div = document.createElement('div');
  div.className = 'msg '+role;
  div.textContent = text;
  area.appendChild(div);
  area.scrollTop = area.scrollHeight;
  return div;
}

async function ggSend() {
  const inp = document.getElementById('gg-input');
  const text = inp.value.trim(); if(!text) return;
  inp.value='';
  appendMsg('gg-chat','user',text);
  const loading = appendMsg('gg-chat','ai loading','Thinking...');
  appState.chatHistory.push({role:'user',content:text});
  const ws = appState.workouts.slice(-10).map(w=>`${new Date(w.date).toLocaleDateString()}: ${w.summary}`).join('\n')||'None';
  const gs = appState.goals.map(g=>`${g.name}: ${g.current||0}/${g.target} ${g.unit}`).join(', ')||'None';
  const sys = `You are FitAI Pro's AI coach. Be encouraging, concise (2-3 sentences), and specific.
Workout history: ${ws}
Goals: ${gs}
Today: ${new Date().toLocaleDateString()}

If user logs a workout, respond with:
<workout_data>{"logged":true,"summary":"brief","exercises":["ex"],"totalReps":50,"goalUpdates":[{"name":"goal","add":20}]}</workout_data>
Then give a motivational response. Otherwise just chat naturally.`;
  const reply = await callClaude(appState.chatHistory.slice(-6), sys);
  appState.chatHistory.push({role:'assistant',content:reply});
  const match = reply.match(/<workout_data>([\s\S]*?)<\/workout_data>/);
  const display = reply.replace(/<workout_data>[\s\S]*?<\/workout_data>/g,'').trim();
  if(match) {
    try {
      const wd = JSON.parse(match[1].trim());
      if(wd.logged) {
        appState.workouts.push({date:new Date().toISOString(),summary:wd.summary,exercises:wd.exercises||[],totalReps:wd.totalReps||0});
        if(wd.goalUpdates) wd.goalUpdates.forEach(gu=>{const g=appState.goals.find(g=>g.name.toLowerCase().includes(gu.name.toLowerCase()));if(g)g.current=(g.current||0)+gu.add;});
        await saveState(); refreshAll();
      }
    } catch(e) {}
  }
  loading.className='msg ai'; loading.textContent=display||reply;
}

async function quickLog(text) {
  document.getElementById('gg-input').value = text;
  appTab('log');
  await ggSend();
}

// ============================================================
// GOALS
// ============================================================
async function setGoal() {
  const inp = document.getElementById('g-input');
  const text = inp.value.trim(); if(!text) return;
  inp.value='';
  const sys=`Parse this fitness goal into JSON only, no markdown, no extra text: {"name":"string","target":number,"unit":"string","period":"weekly/monthly/total"}
Goal: "${text}"`;
  try {
    const r = await callClaude([{role:'user',content:text}],sys);
    const g = JSON.parse(r.replace(/```json|```/g,'').trim());
    g.current=0; g.created=new Date().toISOString();
    appState.goals.push(g);
  } catch(e) {
    appState.goals.push({name:text,target:100,unit:'reps',current:0,period:'weekly',created:new Date().toISOString()});
  }
  await saveState(); renderGoals();
}

// ============================================================
// UI RENDERING
// ============================================================
function refreshAll() { renderMetrics(); renderHistory(); renderGoals(); }

function renderMetrics() {
  const total = appState.workouts.length;
  const now=new Date(); const ws=new Date(now); ws.setDate(now.getDate()-now.getDay()); ws.setHours(0,0,0,0);
  const week = appState.workouts.filter(w=>new Date(w.date)>=ws).length;
  const reps = appState.workouts.reduce((s,w)=>s+(w.totalReps||0),0);
  ['h-total','h-week','h-reps'].forEach((id,i)=>{
    const el=document.getElementById(id); if(el) el.textContent=[total,week,reps>999?(reps/1000).toFixed(1)+'k':reps][i];
  });
}

function renderHistory() {
  const el=document.getElementById('h-list'); if(!el) return;
  if(!appState.workouts.length){el.innerHTML='<div style="text-align:center;padding:2rem;color:var(--text-muted);font-size:0.88rem;">No sessions yet. Start training!</div>';return;}
  el.innerHTML=[...appState.workouts].sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,15).map(w=>`
    <div class="history-item">
      <div class="history-date">${new Date(w.date).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</div>
      <div style="font-size:0.85rem;color:#aaa;margin-bottom:4px;">${w.summary}</div>
      <div>${(w.exercises||[]).map(e=>`<span class="ex-tag">${e}</span>`).join('')}</div>
    </div>`).join('');
}

function renderGoals() {
  const el=document.getElementById('g-list'); if(!el) return;
  if(!appState.goals.length){el.innerHTML='<div style="text-align:center;padding:2rem;color:var(--text-muted);font-size:0.88rem;">No goals set yet.</div>';return;}
  el.innerHTML=appState.goals.map((g,i)=>{
    const pct=Math.min(100,Math.round((g.current||0)/g.target*100));
    return `<div class="goal-item-ui">
      <div style="flex:1;">
        <div style="font-size:0.9rem;font-weight:500;margin-bottom:2px;">${g.name}</div>
        <div style="font-size:0.75rem;color:var(--text-muted);">${g.current||0} / ${g.target} ${g.unit}</div>
        <div class="goal-track" style="margin-top:6px;"><div class="goal-fill" style="width:${pct}%"></div></div>
      </div>
      <span style="font-family:var(--font-mono);font-size:0.78rem;color:var(--green);min-width:36px;text-align:right;">${pct}%</span>
    </div>`;
  }).join('');
}

function renderChart() {
  const ctx2=document.getElementById('vol-chart'); if(!ctx2) return;
  const days=[],counts=[];
  for(let i=6;i>=0;i--){const d=new Date();d.setDate(d.getDate()-i);d.setHours(0,0,0,0);const n=new Date(d);n.setDate(d.getDate()+1);days.push(d.toLocaleDateString('en-US',{weekday:'short'}));counts.push(appState.workouts.filter(w=>{const wd=new Date(w.date);return wd>=d&&wd<n;}).reduce((s,w)=>s+(w.totalReps||0),0));}
  if(volChart) volChart.destroy();
  volChart=new Chart(ctx2,{type:'bar',data:{labels:days,datasets:[{data:counts,backgroundColor:'rgba(181,242,58,0.25)',borderColor:'#b5f23a',borderWidth:1,borderRadius:3,borderSkipped:false}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}},scales:{x:{grid:{display:false},ticks:{font:{size:10},color:'#555'}},y:{grid:{color:'rgba(255,255,255,0.04)'},ticks:{font:{size:10},color:'#555',precision:0},beginAtZero:true}}}});
}

// Init — wait for DOM to be fully ready
document.addEventListener('DOMContentLoaded', () => {
  loadState();
  const aiEx = document.getElementById('ai-ex');
  if(aiEx) aiEx.textContent = 'Push-ups';
  updateExerciseInfo('pushup');
});