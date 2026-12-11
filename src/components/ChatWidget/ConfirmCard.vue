<template>
  <div class="confirm-card">
    <div class="confirm-card-header">
      操作确认
      <span v-if="revision" class="confirm-card-rev">草稿版本 {{ revision }}</span>
    </div>
    <div class="confirm-card-summary">{{ summary }}</div>
    <div v-if="expireAtText" class="confirm-card-expire">有效期至 {{ expireAtText }}</div>

    <div v-if="result" class="confirm-card-result" :class="'is-' + result.type">
      <div>{{ result.message }}</div>
      <div v-if="result.expenseId" class="confirm-card-expense">
        费用编号：{{ result.expenseId }}
        <el-button link type="primary" size="small" @click="goExpense">查看费用页</el-button>
      </div>
      <div v-if="result.hint" class="confirm-card-hint">{{ result.hint }}</div>
    </div>

    <div v-else class="confirm-card-actions">
      <el-button type="primary" size="small" :loading="submitting" :disabled="submitting" @click="handleConfirm">
        确认
      </el-button>
      <el-button size="small" :disabled="submitting" @click="handleCancel">取消</el-button>
    </div>

    <div v-if="result && result.closable" class="confirm-card-actions">
      <el-button size="small" @click="emit('cancel')">关闭</el-button>
    </div>
  </div>
</template>

<script setup name="ConfirmCard">
import { useRouter } from "vue-router"
import { confirmChat } from "@/api/biz/chat"

const props = defineProps({
  confirmId: { type: String, required: true },
  summary: { type: String, default: "" },
  revision: { type: Number, default: null },
  expireAt: { type: String, default: "" }
})
const emit = defineEmits(["cancel", "done"])
const router = useRouter()

/** 请求飞行期间锁定按钮，避免重复点击；客户端不自动重发写操作 */
const submitting = ref(false)
const result = ref(null)

const expireAtText = computed(() => {
  if (!props.expireAt) return ""
  const d = new Date(props.expireAt)
  return isNaN(d.getTime()) ? "" : d.toLocaleTimeString()
})

function goExpense() {
  const { expenseId, projectId } = result.value
  router.push({ path: "/biz/expense", query: projectId ? { expenseId, projectId } : {} })
}

/** 确认：approved=true 才执行写操作；按 status 区分成功/取消/失败/处理中/未知 */
function handleConfirm() {
  if (submitting.value) return
  submitting.value = true
  confirmChat({ confirmId: props.confirmId, approved: true }).then(response => {
    const data = response.data || {}
    applyResult(data)
  }).catch(error => {
    // 网络/接口异常：结果未知，不自动重发，提示先查费用流水
    result.value = {
      type: "warn",
      message: "提交结果未知，请先在费用流水确认是否已入账，不要重复提交",
      hint: (error && error.message) || "",
      closable: true
    }
  }).finally(() => { submitting.value = false })
}

/** 取消：approved=false 丢弃草稿（服务端同时作废确认卡） */
function handleCancel() {
  if (submitting.value) return
  submitting.value = true
  confirmChat({ confirmId: props.confirmId, approved: false }).then(() => {
    emit("cancel")
  }).catch(() => {
    emit("cancel")
  }).finally(() => { submitting.value = false })
}

function applyResult(data) {
  const status = data.status || (data.executed ? "SUCCESS" : "FAILED")
  if (status === "SUCCESS") {
    const origin = data.originExpenseId
    result.value = {
      type: "success",
      message: data.replayed
        ? "该确认已完成（重复确认返回同一结果）"
        : (origin ? "改账成功：原流水 " + origin + " 已作废" : (data.message || "记账成功")),
      expenseId: data.expenseId,
      projectId: data.projectId,
      closable: true
    }
    emit("done", {
      status,
      operation: data.operation,
      expenseId: data.expenseId,
      originExpenseId: origin || null,
      replayed: !!data.replayed
    })
    return
  }
  if (status === "CANCELLED") {
    emit("cancel")
    return
  }
  const dead = ["FAILED", "EXPIRED", "INVALID", "REJECTED"].includes(status)
  result.value = {
    type: dead ? "error" : "warn",
    message: data.message || "操作未执行",
    hint: status === "PROCESSING" || status === "UNKNOWN"
      ? "请先到费用流水核实是否已入账；确认请求不会自动重发"
      : "该确认卡已不可用，请重新发起所需操作",
    closable: true
  }
  if (dead) {
    emit("done", { status, expenseId: null, originExpenseId: null, replayed: false })
  }
}
</script>

<style scoped>
.confirm-card {
  border: 1px solid #e6a23c;
  border-radius: 6px;
  padding: 12px;
  margin: 4px 0 12px;
  background: #fdf6ec;
}
.confirm-card-header { font-size: 13px; font-weight: 600; color: #b88230; margin-bottom: 8px; }
.confirm-card-rev { float: right; font-weight: 400; font-size: 12px; color: #909399; }
.confirm-card-summary { font-size: 13px; color: #606266; line-height: 1.5; word-break: break-word; }
.confirm-card-expire { margin-top: 4px; font-size: 12px; color: #909399; }
.confirm-card-result { margin-top: 8px; font-size: 13px; line-height: 1.6; }
.confirm-card-result.is-success { color: #67c23a; }
.confirm-card-result.is-error { color: #f56c6c; }
.confirm-card-result.is-warn { color: #e6a23c; }
.confirm-card-expense { color: #303133; }
.confirm-card-hint { font-size: 12px; color: #909399; }
.confirm-card-actions { margin-top: 8px; display: flex; gap: 8px; }
</style>
