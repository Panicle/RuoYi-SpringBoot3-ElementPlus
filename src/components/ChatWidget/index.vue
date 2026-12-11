<template>
  <div
    class="chat-widget"
    :class="{ 'is-dragging': dragging }"
    :style="{ left: pos.x + 'px', top: pos.y + 'px' }"
  >
    <!-- 悬浮入口按钮（精灵球，可拖拽） -->
    <transition name="chat-fade">
      <div
        v-if="!open"
        class="chat-toggle"
        role="button"
        aria-label="打开对话精灵（可拖动）"
        title="拖动可移动位置，点击打开对话"
        @pointerdown="startDrag"
        @click="handleOpen"
      >
        <el-badge :value="notifyStore.unreadCount" :hidden="notifyStore.unreadCount <= 0" :max="99" type="danger">
          <orb-sprite :size="64" :drift="0.18" />
        </el-badge>
      </div>
    </transition>

    <!-- 对话面板（跟随落点自动避让屏幕边缘） -->
    <transition name="chat-pop">
      <div v-if="open" class="chat-panel" :style="panelStyle">
        <div class="chat-header">
          <span class="chat-title">对话精灵</span>
          <span class="chat-header-actions">
            <el-button link class="chat-clear" size="small" @click="handleClearSession">清空会话</el-button>
            <el-icon class="chat-close" @click="handleClose"><Close /></el-icon>
          </span>
        </div>
        <div v-if="!configured" class="chat-tip">对话精灵暂不可用（未配置 LLM 或模型服务异常），请稍后再试</div>
        <div ref="msgListRef" class="chat-messages">
          <div
            v-for="(msg, idx) in messages"
            :key="idx"
            :class="['chat-msg', msg.role === 'user' ? 'chat-msg-user' : 'chat-msg-assistant']"
          >
            <div class="chat-msg-body">
              <template v-for="(part, pi) in splitParts(msg.content)" :key="pi">
                <a
                  v-if="part.link"
                  class="chat-doc-link"
                  href="#"
                  @click.prevent="downloadBizFile(part.text)"
                  target="_blank"
                >{{ fileNameOf(part.text) }}</a>
                <span v-else>{{ part.text }}</span>
              </template>
            </div>
          </div>
          <div v-if="currentDraft" class="chat-draft">
            <div class="chat-draft-title">{{ currentDraft.operation === "VOID_EXPENSE" ? "当前作废草稿" : "当前记账草稿" }}</div>
            <div v-if="currentDraft.voidReason" class="chat-draft-row">作废原因：{{ currentDraft.voidReason }}</div>
            <div class="chat-draft-row">课题：{{ draftProject }}</div>
            <div class="chat-draft-row">金额：{{ currentDraft.amount || "未填" }}</div>
            <div class="chat-draft-row">科目：{{ draftCategory }}</div>
            <div class="chat-draft-row">日期：{{ currentDraft.expenseDate || "未填" }}</div>
            <div v-if="missingLabels.length" class="chat-draft-missing">
              待补字段：{{ missingLabels.join("、") }}
            </div>
          </div>
          <confirm-card
            v-if="currentConfirmCard"
            :confirm-id="currentConfirmCard.confirmId"
            :summary="confirmSummary"
            :revision="currentConfirmCard.revision"
            :expire-at="currentConfirmCard.expireAt"
            @cancel="handleConfirmCancel"
            @done="handleConfirmDone"
          />
        </div>
        <div class="chat-footer">
          <el-input
            v-model="input"
            placeholder="请输入您的问题，回车发送"
            :disabled="sending"
            clearable
            @keyup.enter="handleSend"
          />
          <el-button type="primary" :loading="sending" @click="handleSend">发送</el-button>
        </div>
      </div>
    </transition>
  </div>
</template>

<script setup name="ChatWidget">
import { downloadBizFile } from '@/utils/bizFile'
import { ElNotification } from "element-plus"
import { askChat, getChatSession, clearChatSession } from "@/api/biz/chat"
import { useDict } from "@/utils/dict"
import { getToken } from "@/utils/auth"
import useNotifyStore from "@/store/modules/notify"
import ConfirmCard from "./ConfirmCard.vue"
import OrbSprite from "./OrbSprite.vue"

const notifyStore = useNotifyStore()

const ORB_SIZE = 64
const PANEL_WIDTH = 360
const PANEL_HEIGHT = 480
const EDGE = 12
const POS_KEY = "chat-widget-pos"

const open = ref(false)
const sending = ref(false)
const input = ref("")
const messages = ref([])
const configured = ref(true)
const currentConfirmCard = ref(null)
const currentDraft = ref(null)
const missingFields = ref([])
const msgListRef = ref()
const pos = ref(defaultPosition())
const dragging = ref(false)
let wsRef = null
let dragState = null
let justDragged = false

const MISSING_LABELS = { projectId: "课题", amount: "金额", category: "预算科目" }

const missingLabels = computed(() => (missingFields.value || []).map(f => MISSING_LABELS[f] || f))
const draftProject = computed(() => {
  const d = currentDraft.value
  if (!d || !d.projectId) return "未填"
  return (d.projectNo ? d.projectNo + " " : "") + (d.projectName || "") + "（ID " + d.projectId + "）"
})
const { budget_category } = useDict("budget_category")

function categoryLabel(code) {
  return budget_category.value.find(option => option.value === code)?.label || code
}

const draftCategory = computed(() => categoryLabel(currentDraft.value?.category) || "未填")
const confirmSummary = computed(() => {
  const card = currentConfirmCard.value
  const target = card?.params?.category
  const origin = card?.params?.originCategory
  if (!target) return card?.summary
  let summary = card.summary.replace(`科目：${target}`, `科目：${categoryLabel(target)}`)
  if (origin && origin !== target) {
    summary = summary.replace(`${categoryLabel(origin)}改为${target}`, `${categoryLabel(origin)}改为${categoryLabel(target)}`)
  }
  return summary
})

/** 面板跟随精灵落点：上方空间不足时向下开，右侧不足时向左收 */
const panelStyle = computed(() => {
  const vw = window.innerWidth
  const vh = window.innerHeight
  let left = pos.value.x
  let top = pos.value.y + ORB_SIZE + EDGE
  if (left + PANEL_WIDTH + EDGE > vw) left = Math.max(EDGE, vw - PANEL_WIDTH - EDGE)
  if (top + PANEL_HEIGHT + EDGE > vh) top = pos.value.y - PANEL_HEIGHT - EDGE
  top = Math.max(EDGE, Math.min(top, vh - PANEL_HEIGHT - EDGE))
  return { left: left + "px", top: top + "px" }
})

function defaultPosition() {
  const vw = window.innerWidth
  const vh = window.innerHeight
  return { x: Math.max(EDGE, vw - ORB_SIZE - 24), y: Math.max(EDGE, vh - ORB_SIZE - 24) }
}

function clampPosition(x, y) {
  return {
    x: Math.max(EDGE, Math.min(x, window.innerWidth - ORB_SIZE - EDGE)),
    y: Math.max(EDGE, Math.min(y, window.innerHeight - ORB_SIZE - EDGE))
  }
}

function loadPosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(POS_KEY) || "null")
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      pos.value = clampPosition(saved.x, saved.y)
    }
  } catch (e) { /* 忽略损坏的本地记录 */ }
}

function savePosition() {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(pos.value))
  } catch (e) { /* 隐私模式忽略 */ }
}

/** 拖拽：超过阈值才算拖动，松手后保存落点；未拖动则按点击打开 */
function startDrag(event) {
  if (event.button !== undefined && event.button !== 0) return
  justDragged = false
  dragState = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    originX: pos.value.x,
    originY: pos.value.y
  }
  dragging.value = false
  window.addEventListener("pointermove", onDragMove)
  window.addEventListener("pointerup", endDrag)
  window.addEventListener("pointercancel", endDrag)
}

function onDragMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return
  const dx = event.clientX - dragState.startX
  const dy = event.clientY - dragState.startY
  if (!dragging.value && Math.hypot(dx, dy) < 4) return
  dragging.value = true
  justDragged = true
  pos.value = clampPosition(dragState.originX + dx, dragState.originY + dy)
}

function endDrag(event) {
  if (!dragState || (event && event.pointerId !== dragState.pointerId)) return
  if (dragging.value) savePosition()
  dragging.value = false
  dragState = null
  window.removeEventListener("pointermove", onDragMove)
  window.removeEventListener("pointerup", endDrag)
  window.removeEventListener("pointercancel", endDrag)
}

function onResize() {
  pos.value = clampPosition(pos.value.x, pos.value.y)
}

/** 文档下载链接前缀（后端 /profile 静态映射走 dev 代理 / 生产 nginx） */
const baseApi = import.meta.env.VITE_APP_BASE_API

/** 把消息文本按文档下载路径切分成 [文本|链接] 片段（不用 v-html，避免 XSS） */
const DOC_LINK_RE = /(\/profile\/download\/chat\/[\w.-]+)/g
function splitParts(content) {
  const text = content || ""
  const parts = []
  let last = 0
  for (const m of text.matchAll(DOC_LINK_RE)) {
    if (m.index > last) parts.push({ link: false, text: text.slice(last, m.index) })
    parts.push({ link: true, text: m[0] })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ link: false, text: text.slice(last) })
  return parts.length ? parts : [{ link: false, text }]
}

/** 下载路径 → 展示文件名（最后一段） */
function fileNameOf(path) {
  return "📄 " + path.split("/").pop()
}

/** 打开面板：加载会话历史 + 刷新未读计数 + 建立预警推送连接 */
function handleOpen() {
  if (justDragged) {
    justDragged = false
    return
  }
  open.value = true
  loadSession()
  notifyStore.refreshUnreadCount()
  connectWs()
}

/** 关闭面板（服务端会话与草稿保留，重新打开时按需重新发起） */
function handleClose() {
  open.value = false
  handleConfirmCancel()
}

/** 加载会话上下文（{role, content}[]） */
function loadSession() {
  getChatSession().then(response => {
    messages.value = (response.data || []).map(m => ({ role: m.role, content: m.content }))
    scrollToBottom()
  }).catch(() => {})
}

/** 发送消息：POST /biz/chat/ask，追加 assistant 回复；configured=false 显示降级提示条 */
function handleSend() {
  const content = input.value.trim()
  if (!content || sending.value) return
  messages.value.push({ role: "user", content })
  input.value = ""
  sending.value = true
  askChat({ message: content }).then(response => {
    const data = response.data || {}
    configured.value = data.configured !== false
    messages.value.push({ role: "assistant", content: data.reply || "" })
    // 新卡替换旧卡；草稿与待补字段按本轮工具结果刷新
    currentConfirmCard.value = data.confirmCard || null
    currentDraft.value = data.draft || null
    missingFields.value = data.missingFields || []
  }).catch(() => {
    messages.value.push({ role: "assistant", content: "请求失败，请稍后重试" })
  }).finally(() => {
    sending.value = false
    scrollToBottom()
  })
}

/** 确认卡片取消：关闭卡片并清空草稿展示 */
function handleConfirmCancel() {
  currentConfirmCard.value = null
  currentDraft.value = null
  missingFields.value = []
}

/** 确认结束：成功时回显费用编号；失败/失效时保留卡片展示原因，由用户点「关闭」收起 */
function handleConfirmDone(payload) {
  if (payload && payload.status === "SUCCESS") {
    messages.value.push({
      role: "assistant",
      content: payload.operation === "VOID_EXPENSE"
        ? "流水 " + payload.expenseId + " 已作废，预算已回冲"
        : payload.originExpenseId
        ? "改账完成：原流水 " + payload.originExpenseId + " 已作废，新流水 " + payload.expenseId
          + " 已生成（可在费用管理页核对）"
        : "已记账，费用编号 " + payload.expenseId + "（可在费用管理页核对）"
    })
  }
  currentDraft.value = null
  missingFields.value = []
  scrollToBottom()
}

/** 清空会话：服务端同时作废当前草稿与确认卡，旧卡确认将被拒绝 */
function handleClearSession() {
  clearChatSession().then(() => {
    messages.value = []
    handleConfirmCancel()
  }).catch(() => {})
}

/**
 * WebSocket /ws/pet 预警推送（挂载即连接，供通知铃铛实时刷新 + 本处弹窗提示）。
 * 连接失败静默降级不阻塞；payload 为 JSON 文本 {alertId,title,content,alertType,alertLevel}，
 * 收到即刷新全局未读计数，并用 ElNotification 弹窗（title=预警标题，message=内容）。
 */
function connectWs() {
  if (!window.WebSocket || wsRef) return
  const token = getToken()
  if (!token) return
  try {
    const protocol = location.protocol === "https:" ? "wss:" : "ws:"
    const ws = new WebSocket(protocol + "//" + location.host + "/ws/pet?token=" + encodeURIComponent(token))
    wsRef = ws
    ws.onmessage = (event) => {
      notifyStore.refreshUnreadCount()
      let title = ""
      let message = ""
      try {
        const data = JSON.parse(event.data)
        title = data && data.title ? data.title : ""
        message = data && data.content ? data.content : ""
      } catch (e) { /* 非 JSON 推送：仅刷新未读计数 */ }
      ElNotification({
        title: title || "新的预警通知",
        message: message || '请前往"我的通知"查看',
        type: "warning",
        duration: 4500
      })
    }
    ws.onclose = () => { wsRef = null }
    ws.onerror = () => { wsRef = null }
  } catch (e) {
    wsRef = null
  }
}

/** 滚动到底部 */
function scrollToBottom() {
  nextTick(() => {
    if (msgListRef.value) {
      msgListRef.value.scrollTop = msgListRef.value.scrollHeight
    }
  })
}

onMounted(() => {
  loadPosition()
  window.addEventListener("resize", onResize)
  connectWs()
})

onUnmounted(() => {
  window.removeEventListener("resize", onResize)
  window.removeEventListener("pointermove", onDragMove)
  window.removeEventListener("pointerup", endDrag)
  window.removeEventListener("pointercancel", endDrag)
  if (wsRef) {
    try { wsRef.close() } catch (e) { /* 忽略 */ }
    wsRef = null
  }
})
</script>

<style scoped>
.chat-widget { position: fixed; z-index: 2000; }
.chat-widget.is-dragging { user-select: none; }
.chat-toggle {
  display: inline-flex;
  cursor: grab;
  touch-action: none;
  filter: drop-shadow(0 4px 14px rgba(163, 255, 0, 0.35));
  transition: transform 0.2s ease;
}
.chat-toggle:active { cursor: grabbing; }
.chat-toggle:hover { transform: scale(1.06); }
.chat-widget.is-dragging .chat-toggle { transition: none; transform: none; }
.chat-panel {
  position: fixed;
  width: 360px;
  height: 480px;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.chat-header {
  height: 48px;
  padding: 0 16px;
  background: #409eff;
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}
.chat-title { font-size: 15px; font-weight: 600; }
.chat-header-actions { display: flex; align-items: center; gap: 8px; }
.chat-clear { color: #fff; font-size: 12px; }
.chat-close { cursor: pointer; }
.chat-tip {
  padding: 8px 12px;
  background: #fdf6ec;
  color: #e6a23c;
  font-size: 12px;
  border-bottom: 1px solid #faecd8;
  flex-shrink: 0;
}
.chat-messages { flex: 1; overflow-y: auto; padding: 12px; }
.chat-msg { margin-bottom: 12px; display: flex; }
.chat-msg-user { justify-content: flex-end; }
.chat-msg-assistant { justify-content: flex-start; }
.chat-msg-body {
  max-width: 80%;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1.5;
  word-break: break-word;
  white-space: pre-wrap;
}
.chat-msg-user .chat-msg-body { background: #409eff; color: #fff; }
.chat-msg-assistant .chat-msg-body { background: #f4f4f5; color: #303133; }
.chat-doc-link { color: #409eff; text-decoration: underline; word-break: break-all; }
.chat-draft {
  border: 1px dashed #c0c4cc;
  border-radius: 6px;
  padding: 8px 12px;
  margin: 4px 0 12px;
  background: #fafafa;
  font-size: 12px;
  color: #606266;
  line-height: 1.6;
}
.chat-draft-title { font-weight: 600; color: #303133; margin-bottom: 4px; }
.chat-draft-missing { margin-top: 4px; color: #e6a23c; font-weight: 600; }
.chat-footer {
  padding: 12px;
  border-top: 1px solid #ebeef5;
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
.chat-footer .el-input { flex: 1; }

.chat-pop-enter-active, .chat-pop-leave-active { transition: all 0.2s ease; }
.chat-pop-enter-from, .chat-pop-leave-to { opacity: 0; transform: translateY(16px); }
.chat-fade-enter-active, .chat-fade-leave-active { transition: all 0.2s ease; }
.chat-fade-enter-from, .chat-fade-leave-to { opacity: 0; transform: scale(0.8); }
</style>
