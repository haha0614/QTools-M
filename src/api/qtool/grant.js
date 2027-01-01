import request from '@/utils/request'

/**
 * 工具可见白名单 API（2027-01-01 工具可见权限）
 *
 * 后端 ToolGrantController（/api/qtool/grant/**），权限码复用 qtool:admin:list / qtool:admin:edit。
 * 双入口共用同一张 tool_user_grant 表：
 *   - 工具管理页「授权用户」弹窗：按工具维度（by-tool / save-by-tool）
 *   - 用户管理页「工具权限」弹窗：按用户维度（by-user / save-by-user）
 * 两个保存接口都是「全量覆盖」语义：先清空该维度全部授权，再按传入名单重建。
 */

// 某工具的白名单（含过期行，expired 标记由后端算）
export function listToolGrants(toolId) {
  return request({
    url: '/api/qtool/grant/by-tool/' + toolId,
    method: 'get'
  })
}

// 按工具全量覆盖白名单：data = { toolId, userIds: [], expireAt: 'yyyy-MM-dd HH:mm:ss' | null }
export function saveToolGrants(data) {
  return request({
    url: '/api/qtool/grant/save-by-tool',
    method: 'post',
    data
  })
}

// 某用户的白名单（含过期行）
export function listUserGrants(userId) {
  return request({
    url: '/api/qtool/grant/by-user/' + userId,
    method: 'get'
  })
}

// 按用户全量覆盖白名单：data = { userId, toolIds: [], expireAt: 'yyyy-MM-dd HH:mm:ss' | null }
export function saveUserGrants(data) {
  return request({
    url: '/api/qtool/grant/save-by-user',
    method: 'post',
    data
  })
}

// 授权弹窗的候选用户（app_user 最小投影，可按用户名/昵称过滤）
export function listGrantUsers(keyword) {
  return request({
    url: '/api/qtool/grant/users',
    method: 'get',
    params: { keyword: keyword || undefined }
  })
}
