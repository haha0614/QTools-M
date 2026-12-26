import request from '@/utils/request'

// 运行状态总览：8765 重签 sidecar + QToolsWatchdog 计划任务
export function getRuntimeOverview() {
  return request({
    url: '/monitor/runtime/overview',
    method: 'get'
  })
}

// 日志尾部：service = 'sidecar' | 'watchdog'
export function getRuntimeLogs(service, lines = 100) {
  return request({
    url: '/monitor/runtime/logs',
    method: 'get',
    params: { service, lines }
  })
}

// 8765 重签 sidecar：启动 / 停止 / 重启
export function startSidecar() {
  return request({
    url: '/monitor/runtime/sidecar/start',
    method: 'post'
  })
}

export function stopSidecar() {
  return request({
    url: '/monitor/runtime/sidecar/stop',
    method: 'post'
  })
}

export function restartSidecar() {
  return request({
    url: '/monitor/runtime/sidecar/restart',
    method: 'post'
  })
}

// QToolsWatchdog 计划任务：立即巡检 / 启用 / 禁用 / 注册（重新注册）
export function runWatchdog() {
  return request({
    url: '/monitor/runtime/watchdog/run',
    method: 'post'
  })
}

export function enableWatchdog() {
  return request({
    url: '/monitor/runtime/watchdog/enable',
    method: 'post'
  })
}

export function disableWatchdog() {
  return request({
    url: '/monitor/runtime/watchdog/disable',
    method: 'post'
  })
}

export function registerWatchdog() {
  return request({
    url: '/monitor/runtime/watchdog/register',
    method: 'post'
  })
}
