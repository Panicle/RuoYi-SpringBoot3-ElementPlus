import request from '@/utils/request'

// ===== 对话精灵 /biz/chat =====

// 8. 对话（body: {message} → {reply, configured, confirmCard?, draft?, missingFields?}；configured=false 表示 LLM 未配置）
export function askChat(data) {
  return request({
    url: '/biz/chat/ask',
    method: 'post',
    data: data
  })
}

// 9. 会话上下文（{role, content}[]）
export function getChatSession() {
  return request({
    url: '/biz/chat/session',
    method: 'get'
  })
}

// 9.1 清空会话（同时作废当前记账草稿与确认卡）
export function clearChatSession() {
  return request({
    url: '/biz/chat/session',
    method: 'delete'
  })
}

// 10. 确认卡片回调（body: {confirmId, approved} → {status, executed, message, replayed, expenseId?}）
export function confirmChat(data) {
  return request({
    url: '/biz/chat/confirm',
    method: 'post',
    data: data
  })
}
