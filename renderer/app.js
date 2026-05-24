/* ── 常量 ── */
const RING_CIRCUMFERENCE = 2 * Math.PI * 88  // 约 553

const MODE = {
  WORK: 'work',
  SHORT_BREAK: 'short_break',
  LONG_BREAK: 'long_break'
}

const MODE_CONFIG = {
  [MODE.WORK]: { label: '专注', duration: 25, bodyClass: '' },
  [MODE.SHORT_BREAK]: { label: '短休息', duration: 5, bodyClass: 'mode-break' },
  [MODE.LONG_BREAK]: { label: '长休息', duration: 15, bodyClass: 'mode-long-break' }
}

/* ── 状态 ── */
const state = {
  mode: MODE.WORK,
  secondsLeft: 25 * 60,
  totalSeconds: 25 * 60,
  running: false,
  intervalId: null,
  workCount: 0,          // 当前大轮中已完成 work 数
  todayCount: 0,
  currentTaskId: null,
  tasks: [],
  sessions: [],
  statsRange: 'week',
  settings: {
    workDuration: 25,
    shortBreak: 5,
    longBreak: 15,
    longBreakInterval: 4
  }
}

/* ── DOM refs ── */
const $ = (id) => document.getElementById(id)
const modeLabel = $('modeLabel')
const timerDisplay = $('timerDisplay')
const ringProgress = $('ringProgress')
const startBtn = $('startBtn')
const resetBtn = $('resetBtn')
const skipBtn = $('skipBtn')
const todayCount = $('todayCount')
const currentTaskName = $('currentTaskName')
const clearTaskBtn = $('clearTaskBtn')
const sessionDots = $('sessionDots')
const taskInput = $('taskInput')
const addTaskBtn = $('addTaskBtn')
const taskList = $('taskList')
const taskEmpty = $('taskEmpty')
const statsChart = $('statsChart')
const statTotal = $('statTotal')
const statHours = $('statHours')
const statStreak = $('statStreak')

/* ── 初始化 ── */
async function init() {
  state.settings = (await window.api.store.get('settings')) || state.settings
  state.tasks = (await window.api.store.get('tasks')) || []
  state.sessions = (await window.api.store.get('sessions')) || []
  state.todayCount = countTodayPomodoros()

  // 今日绑定任务恢复
  const savedTaskId = await window.api.store.get('currentTaskId')
  if (savedTaskId && state.tasks.find(t => t.id === savedTaskId && !t.done)) {
    setCurrentTask(savedTaskId, false)
  }

  applyMode(MODE.WORK)
  renderTaskList()
  renderDots()
  updateTimerUI()

  // 托盘命令监听
  window.api.onTrayToggle(() => toggleTimer())
  window.api.onTraySkip(() => skipSession())
}

/* ── 时间工具 ── */
function fmt(seconds) {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0')
  const s = (seconds % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

function todayDateStr() {
  return new Date().toISOString().slice(0, 10)
}

/* ── 模式切换 ── */
function applyMode(mode) {
  state.mode = mode
  const cfg = MODE_CONFIG[mode]
  const secs = cfg.duration * 60
  state.secondsLeft = secs
  state.totalSeconds = secs
  state.running = false
  clearInterval(state.intervalId)
  state.intervalId = null

  modeLabel.textContent = cfg.label
  document.body.className = cfg.bodyClass
  startBtn.textContent = '开始'
  updateTimerUI()
  updateTray()
}

/* ── 计时器控制 ── */
function toggleTimer() {
  if (state.running) pauseTimer()
  else startTimer()
}

function startTimer() {
  state.running = true
  startBtn.textContent = '暂停'
  state.intervalId = setInterval(tick, 1000)
}

function pauseTimer() {
  state.running = false
  startBtn.textContent = '继续'
  clearInterval(state.intervalId)
}

function tick() {
  state.secondsLeft--
  updateTimerUI()
  updateTray()

  if (state.secondsLeft <= 0) {
    onSessionEnd()
  }
}

function onSessionEnd() {
  clearInterval(state.intervalId)
  state.running = false

  if (state.mode === MODE.WORK) {
    recordSession()
    state.workCount++
    state.todayCount++
    todayCount.textContent = state.todayCount

    // 当前任务番茄+1
    if (state.currentTaskId) {
      const task = state.tasks.find(t => t.id === state.currentTaskId)
      if (task) {
        task.pomodoros++
        persistTasks()
        renderTaskList()
      }
    }

    renderDots()
    playSound('work_end')
    window.api.notify.show('专注结束', '该休息了！')

    if (state.workCount % state.settings.longBreakInterval === 0) {
      applyMode(MODE.LONG_BREAK)
    } else {
      applyMode(MODE.SHORT_BREAK)
    }
  } else {
    playSound('break_end')
    window.api.notify.show('休息结束', '准备开始下一个番茄！')
    applyMode(MODE.WORK)
  }
}

function skipSession() {
  if (state.mode === MODE.WORK) {
    state.workCount++
    renderDots()
    if (state.workCount % state.settings.longBreakInterval === 0) {
      applyMode(MODE.LONG_BREAK)
    } else {
      applyMode(MODE.SHORT_BREAK)
    }
  } else {
    applyMode(MODE.WORK)
  }
}

function resetTimer() {
  clearInterval(state.intervalId)
  applyMode(state.mode)
}

/* ── UI 更新 ── */
function updateTimerUI() {
  timerDisplay.textContent = fmt(state.secondsLeft)

  const progress = state.secondsLeft / state.totalSeconds
  const offset = RING_CIRCUMFERENCE * (1 - progress)
  ringProgress.style.strokeDashoffset = offset
  ringProgress.style.strokeDasharray = RING_CIRCUMFERENCE

  todayCount.textContent = state.todayCount
}

function updateTray() {
  const label = MODE_CONFIG[state.mode].label
  window.api.tray.update(`${label} ${fmt(state.secondsLeft)}`)
}

function renderDots() {
  const total = state.settings.longBreakInterval
  sessionDots.innerHTML = ''
  for (let i = 0; i < total; i++) {
    const dot = document.createElement('div')
    dot.className = 'dot'
    if (i < state.workCount % total) dot.classList.add('done')
    else if (i === state.workCount % total && state.mode === MODE.WORK) dot.classList.add('current')
    sessionDots.appendChild(dot)
  }
}

/* ── 数据持久化 ── */
function recordSession() {
  const session = {
    id: Date.now().toString(),
    taskId: state.currentTaskId,
    date: todayDateStr(),
    startAt: Date.now() - state.totalSeconds * 1000,
    endAt: Date.now(),
    type: 'work',
    completed: true
  }
  state.sessions.push(session)
  window.api.store.set('sessions', state.sessions)
}

async function persistTasks() {
  await window.api.store.set('tasks', state.tasks)
}

/* ── 任务管理 ── */
function addTask(title) {
  title = title.trim()
  if (!title) return
  const task = {
    id: Date.now().toString(),
    title,
    createdAt: Date.now(),
    pomodoros: 0,
    done: false
  }
  state.tasks.unshift(task)
  persistTasks()
  renderTaskList()
  taskInput.value = ''
}

function setCurrentTask(id, persist = true) {
  state.currentTaskId = id
  const task = id ? state.tasks.find(t => t.id === id) : null
  currentTaskName.textContent = task ? task.title : '无绑定任务'
  clearTaskBtn.style.display = id ? '' : 'none'
  if (persist) window.api.store.set('currentTaskId', id)
  renderTaskList()
}

function toggleTaskDone(id) {
  const task = state.tasks.find(t => t.id === id)
  if (!task) return
  task.done = !task.done
  if (task.done && state.currentTaskId === id) setCurrentTask(null)
  persistTasks()
  renderTaskList()
}

function deleteTask(id) {
  state.tasks = state.tasks.filter(t => t.id !== id)
  if (state.currentTaskId === id) setCurrentTask(null)
  persistTasks()
  renderTaskList()
}

function renderTaskList() {
  taskList.innerHTML = ''
  const visible = state.tasks.filter(t => !t.done).concat(state.tasks.filter(t => t.done))

  if (visible.length === 0) {
    taskEmpty.style.display = 'block'
    return
  }
  taskEmpty.style.display = 'none'

  visible.forEach(task => {
    const li = document.createElement('li')
    li.className = 'task-item'
    if (task.done) li.classList.add('done-task')
    if (task.id === state.currentTaskId) li.classList.add('active-task')

    li.innerHTML = `
      <span class="task-title">${escHtml(task.title)}</span>
      <span class="task-pomodoros">🍅 ${task.pomodoros}</span>
      <div class="task-actions">
        <button class="task-btn" data-action="bind" data-id="${task.id}" title="绑定到计时器">◎</button>
        <button class="task-btn" data-action="done" data-id="${task.id}" title="${task.done ? '取消完成' : '标记完成'}">${task.done ? '↩' : '✓'}</button>
        <button class="task-btn" data-action="del" data-id="${task.id}" title="删除">✕</button>
      </div>
    `
    taskList.appendChild(li)
  })
}

function escHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function countTodayPomodoros() {
  const today = todayDateStr()
  return state.sessions.filter(s => s.date === today && s.type === 'work' && s.completed).length
}

/* ── 统计图表 ── */
function renderStats() {
  const range = state.statsRange
  const days = range === 'week' ? 7 : 30
  const ctx = statsChart.getContext('2d')
  const dpr = window.devicePixelRatio || 1

  // 统计每日番茄数
  const buckets = {}
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    buckets[d.toISOString().slice(0, 10)] = 0
  }
  state.sessions.forEach(s => {
    if (s.type === 'work' && s.completed && buckets[s.date] !== undefined) {
      buckets[s.date]++
    }
  })

  const labels = Object.keys(buckets)
  const values = Object.values(buckets)
  const maxVal = Math.max(...values, 1)

  // 响应式 canvas 尺寸
  const rect = statsChart.getBoundingClientRect()
  statsChart.width = rect.width * dpr
  statsChart.height = rect.height * dpr
  ctx.scale(dpr, dpr)

  const W = rect.width
  const H = rect.height
  const padL = 28, padR = 10, padT = 16, padB = 36
  const chartW = W - padL - padR
  const chartH = H - padT - padB
  const barW = chartW / labels.length * 0.6
  const gap = chartW / labels.length

  ctx.clearRect(0, 0, W, H)

  // 网格线
  ctx.strokeStyle = 'rgba(255,255,255,0.06)'
  ctx.lineWidth = 1
  for (let i = 0; i <= 4; i++) {
    const y = padT + chartH - (i / 4) * chartH
    ctx.beginPath()
    ctx.moveTo(padL, y)
    ctx.lineTo(W - padR, y)
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.3)'
    ctx.font = '9px sans-serif'
    ctx.fillText(Math.round(maxVal * i / 4), 0, y + 3)
  }

  // 柱状图
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e74c3c'

  labels.forEach((label, i) => {
    const val = values[i]
    const barH = val === 0 ? 0 : Math.max(4, (val / maxVal) * chartH)
    const x = padL + i * gap + (gap - barW) / 2
    const y = padT + chartH - barH

    ctx.fillStyle = val > 0 ? accent : 'rgba(255,255,255,0.08)'
    ctx.beginPath()
    ctx.roundRect(x, y, barW, barH, 3)
    ctx.fill()

    // 日期标签（本周显示周几，本月显示日）
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.font = '9px sans-serif'
    ctx.textAlign = 'center'
    const dateObj = new Date(label + 'T00:00:00')
    const dayLabel = range === 'week'
      ? ['日', '一', '二', '三', '四', '五', '六'][dateObj.getDay()]
      : String(dateObj.getDate())
    ctx.fillText(dayLabel, x + barW / 2, H - padB + 14)
  })

  // 汇总
  const totalPomo = state.sessions.filter(s => s.type === 'work' && s.completed && buckets[s.date] !== undefined).length
  statTotal.textContent = totalPomo
  statHours.textContent = ((totalPomo * state.settings.workDuration) / 60).toFixed(1) + 'h'

  // 连续天数（从今天往前数）
  let streak = 0
  const sortedDays = [...labels].reverse()
  for (const d of sortedDays) {
    if (buckets[d] > 0) streak++
    else break
  }
  statStreak.textContent = streak
}

/* ── 音效 (Web Audio API) ── */
function playSound(type) {
  try {
    const ctx = new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)

    if (type === 'work_end') {
      // 叮叮叮三声
      osc.frequency.setValueAtTime(880, ctx.currentTime)
      osc.frequency.setValueAtTime(1100, ctx.currentTime + 0.15)
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.30)
      gain.gain.setValueAtTime(0.4, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55)
      osc.start(ctx.currentTime)
      osc.stop(ctx.currentTime + 0.55)
    } else {
      // 单声叮
      osc.frequency.setValueAtTime(660, ctx.currentTime)
      gain.gain.setValueAtTime(0.3, ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4)
      osc.start(ctx.currentTime)
      osc.stop(ctx.currentTime + 0.4)
    }

    osc.onended = () => ctx.close()
  } catch (e) {
    // 音频不可用时静默忽略
  }
}

/* ── 事件绑定 ── */
startBtn.addEventListener('click', toggleTimer)
resetBtn.addEventListener('click', resetTimer)
skipBtn.addEventListener('click', skipSession)

clearTaskBtn.addEventListener('click', () => setCurrentTask(null))

taskInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') addTask(taskInput.value)
})
addTaskBtn.addEventListener('click', () => addTask(taskInput.value))

taskList.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]')
  if (!btn) return
  const { action, id } = btn.dataset
  if (action === 'bind') {
    if (state.currentTaskId === id) {
      setCurrentTask(null)
    } else {
      setCurrentTask(id)
      // 切到计时器 tab
      switchTab('timer')
    }
  } else if (action === 'done') {
    toggleTaskDone(id)
  } else if (action === 'del') {
    deleteTask(id)
  }
})

// Tab 切换
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab))
})

function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name))
  document.querySelectorAll('.tab-content').forEach(s => s.classList.toggle('active', s.id === `tab-${name}`))
  if (name === 'stats') renderStats()
}

// 统计范围切换
document.querySelectorAll('.stat-range').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.stat-range').forEach(b => b.classList.remove('active'))
    btn.classList.add('active')
    state.statsRange = btn.dataset.range
    renderStats()
  })
})

/* ── 启动 ── */
init()
