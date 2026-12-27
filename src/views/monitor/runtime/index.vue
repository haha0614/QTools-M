<template>
  <div class="app-container runtime-page">
    <div class="page-head">
      <div class="page-head__main">
        <h2 class="page-title">运行状态</h2>
        <p class="page-desc">监控 8765 sidecar、QToolsWatchdog 计划任务、重签 / 详情 / 下载队列与后台定时任务，查看服务器与本机各服务运行状态；可启停 / 重启 sidecar、立即巡检、启用 / 禁用与重新注册看门狗任务。</p>
      </div>
      <div class="toolbar">
        <div class="toolbar__auto">
          <span class="toolbar-label">自动刷新</span>
          <el-switch v-model="autoRefresh" @change="onAutoRefreshChange" />
          <span class="toolbar-hint">每 10 秒</span>
        </div>
        <el-button type="primary" icon="Refresh" :loading="refreshing" @click="refreshAll">刷新</el-button>
        <span class="refresh-state">
          <template v-if="lastRefreshAt">最后刷新：{{ lastRefreshAt }}</template>
          <template v-else-if="!refreshing">尚未刷新</template>
          <span v-if="refreshing" class="refresh-loading">刷新中…</span>
        </span>
      </div>
    </div>

    <el-alert v-if="errorMsg" class="page-alert" type="error" :title="errorMsg" :closable="false" show-icon>
      <div class="alert-body">
        <span>{{ overview ? '已保留上次成功获取的数据，页面可能不是最新状态。' : '当前暂无运行状态数据，请点击重试。' }}</span>
        <el-button type="primary" size="small" icon="Refresh" :loading="refreshing" @click="refreshAll">重试</el-button>
      </div>
    </el-alert>
    <el-alert v-if="logsError" class="page-alert" type="warning" :title="logsError" :closable="false" show-icon />

    <div class="runtime-grid">
      <!-- 卡片 1：8765 重签 sidecar -->
      <el-card shadow="never" class="runtime-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><Monitor /></el-icon>
              <span>8765 重签 sidecar</span>
            </div>
            <el-tag :type="sidecarTag.type" effect="light" round>{{ sidecarTag.text }}</el-tag>
          </div>
        </template>

        <p class="card-role">
          <strong class="card-role__label">作用</strong>
          本机 Node 进程（127.0.0.1:8765），负责获取 m3u8 播放签名：优先用纯 HTTP（自动解源站 403 挑战）从详情页提取，失败时才回退 playwright-core 驱动本机 Chrome 渲染；主要承担下载签名、预取、源站刷新与 RSS 轮询等浏览器自动化任务。播放列表签名过期已由 Java 后端直接同步重签并重试，不依赖本服务（仅纯 HTTP 重签失败时把运行中的 sidecar 当作可选兜底）。
        </p>

        <el-alert
          v-if="sidecar && sidecar.error"
          class="card-alert"
          :type="sidecar.running ? 'warning' : 'error'"
          :title="'sidecar 异常：' + sidecar.error"
          :closable="false"
          show-icon
        />

        <el-descriptions :column="descColumns" border size="small" label-width="120px" class="runtime-desc">
          <el-descriptions-item label="监听端口">{{ sidecar && sidecar.port !== null && sidecar.port !== undefined ? sidecar.port : '—' }}</el-descriptions-item>
          <el-descriptions-item label="延迟">{{ latencyText }}</el-descriptions-item>
          <el-descriptions-item label="PID">{{ pidText }}</el-descriptions-item>
          <el-descriptions-item label="内存">{{ memoryText }}</el-descriptions-item>
          <el-descriptions-item label="Chrome 子进程">{{ chromeText }}</el-descriptions-item>
          <el-descriptions-item label="运行时长">{{ uptimeText }}</el-descriptions-item>
          <el-descriptions-item label="浏览器连接">{{ browserText }}</el-descriptions-item>
          <el-descriptions-item label="接口健康"><span :class="healthClass">{{ healthText }}</span></el-descriptions-item>
          <el-descriptions-item label="刷新型任务" :span="fullSpan">{{ refreshTaskText }}</el-descriptions-item>
          <el-descriptions-item label="重签队列">{{ resignQueueText }}</el-descriptions-item>
          <el-descriptions-item label="详情队列">{{ detailQueueText }}</el-descriptions-item>
          <el-descriptions-item label="下载队列">{{ downloadQueueText }}</el-descriptions-item>
          <el-descriptions-item label="启动时间">{{ startedAtText }}</el-descriptions-item>
          <el-descriptions-item label="服务 / 运行环境" :span="fullSpan">{{ runtimeEnvText }}</el-descriptions-item>
          <el-descriptions-item label="日志文件" :span="fullSpan">
            <code class="path-text">{{ (sidecar && sidecar.logFile) || '—' }}</code>
          </el-descriptions-item>
        </el-descriptions>

        <div class="card-actions">
          <el-button
            type="success"
            plain
            icon="VideoPlay"
            :disabled="!canStartSidecar || !!actionLoading"
            :loading="actionLoading === 'sidecar:start'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleSidecarStart"
          >启动</el-button>
          <el-button
            type="danger"
            plain
            icon="VideoPause"
            :disabled="!canStopSidecar || !!actionLoading"
            :loading="actionLoading === 'sidecar:stop'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleSidecarStop"
          >停止</el-button>
          <el-button
            type="warning"
            plain
            icon="Refresh"
            :disabled="!canRestartSidecar || !!actionLoading"
            :loading="actionLoading === 'sidecar:restart'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleSidecarRestart"
          >重启</el-button>
          <span class="action-hint">停止或重启后，后端播放请求或已启用的 watchdog 会自动拉起 sidecar。</span>
        </div>

        <div class="log-section">
          <div class="log-head">
            <span class="log-title">sidecar 最近日志</span>
            <span class="log-sub">最多 {{ LOG_LINES }} 行 · 只读</span>
          </div>
          <div v-if="sidecarFiles.length > 1" class="log-tabs">
            <button
              v-for="file in sidecarFiles"
              :key="file.name"
              type="button"
              class="log-tab"
              :class="{ active: sidecarActive && sidecarActive.name === file.name }"
              @click="selectSidecarLog(file.name)"
            >{{ file.name }}</button>
          </div>
          <div v-if="sidecarActive" class="log-meta">
            <span class="mono">{{ sidecarActive.name }}</span>
            <span>{{ formatBytes(sidecarActive.sizeBytes) }} · {{ formatDateTime(sidecarActive.mtime) }}</span>
          </div>
          <div ref="sidecarLogRef" class="log-box">
            <pre v-if="sidecarLogLines.length" class="log-pre">{{ sidecarLogLines.join('\n') }}</pre>
            <div v-else class="log-empty">暂无日志</div>
          </div>
        </div>
      </el-card>

      <!-- 卡片 2：QToolsWatchdog 计划任务 -->
      <el-card shadow="never" class="runtime-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><Timer /></el-icon>
              <span>QToolsWatchdog 计划任务</span>
            </div>
            <el-tag :type="watchdogTag.type" effect="light" round>{{ watchdogTag.text }}</el-tag>
          </div>
        </template>

        <p class="card-role">
          <strong class="card-role__label">作用</strong>
          Windows 计划任务每 5 分钟短时巡检：3307 MySQL、6379 Redis、8080 后端、80 nginx、8765 sidecar、11434 Ollama 缺位时自动拉起，清理残留的 Playwright 孤儿 Chrome，并按需运行补日期泵；独立于后端进程，后端挂了也能被它拉起。存在 data/.guard-stop 时跳过自愈，服务全部健康时不写日志。
        </p>

        <el-alert
          v-if="watchdog && watchdog.error"
          class="card-alert"
          type="warning"
          :title="'watchdog 异常：' + watchdog.error"
          :closable="false"
          show-icon
        />

        <el-descriptions :column="descColumns" border size="small" label-width="120px" class="runtime-desc">
          <el-descriptions-item label="计划任务名">
            <code class="path-text">{{ (watchdog && watchdog.taskName) || '—' }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="任务状态">{{ (watchdog && watchdog.state) || '—' }}</el-descriptions-item>
          <el-descriptions-item label="上次运行">{{ formatDateTime(watchdog && watchdog.lastRunTime) }}</el-descriptions-item>
          <el-descriptions-item label="上次结果"><span :class="lastResultClass">{{ lastResultText }}</span></el-descriptions-item>
          <el-descriptions-item label="下次运行">{{ formatDateTime(watchdog && watchdog.nextRunTime) }}</el-descriptions-item>
          <el-descriptions-item label="自愈开关">
            <template v-if="watchdog && watchdog.guardStop">
              <el-tag type="warning" size="small" effect="light">已暂停自愈</el-tag>
              <span class="guard-note">data/.guard-stop 存在</span>
            </template>
            <span v-else>{{ watchdog ? '正常（未暂停）' : '—' }}</span>
          </el-descriptions-item>
          <el-descriptions-item label="最近日志写入">{{ formatDateTime(watchdog && watchdog.lastLogAt) }}</el-descriptions-item>
          <el-descriptions-item label="日志修改时间">{{ formatDateTime(watchdog && watchdog.logMtime) }}</el-descriptions-item>
          <el-descriptions-item label="日志大小">{{ formatBytes(watchdog && watchdog.logSizeBytes) }}</el-descriptions-item>
          <el-descriptions-item label="注册状态">{{ registerStateText }}</el-descriptions-item>
          <el-descriptions-item label="日志路径" :span="fullSpan">
            <code class="path-text">{{ (watchdog && watchdog.logFile) || '—' }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="最近一行" :span="fullSpan">
            <code class="last-line">{{ (watchdog && watchdog.lastLogLine) || '—' }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="任务动作" :span="fullSpan">
            <template v-if="watchdogActions.length">
              <div v-for="(act, index) in watchdogActions" :key="index" class="action-item">
                <code class="path-text">{{ act }}</code>
              </div>
            </template>
            <span v-else>—</span>
          </el-descriptions-item>
        </el-descriptions>

        <div class="card-actions">
          <el-button
            type="primary"
            plain
            icon="CaretRight"
            :disabled="!canRunWatchdog || !!actionLoading"
            :loading="actionLoading === 'watchdog:run'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogRun"
          >立即巡检</el-button>
          <el-button
            type="success"
            plain
            icon="CircleCheck"
            :disabled="!canEnableWatchdog || !!actionLoading"
            :loading="actionLoading === 'watchdog:enable'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogEnable"
          >启用</el-button>
          <el-button
            type="warning"
            plain
            icon="SwitchButton"
            :disabled="!canDisableWatchdog || !!actionLoading"
            :loading="actionLoading === 'watchdog:disable'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogDisable"
          >禁用</el-button>
          <el-button
            type="primary"
            plain
            icon="Plus"
            :disabled="!!actionLoading"
            :loading="actionLoading === 'watchdog:register'"
            v-hasPermi="['monitor:runtime:operate']"
            @click="handleWatchdogRegister"
          >{{ registerLabel }}</el-button>
        </div>

        <div class="log-section">
          <div class="log-head">
            <span class="log-title">watchdog 最近日志</span>
            <span class="log-sub">最多 {{ LOG_LINES }} 行 · 只读</span>
          </div>
          <div v-if="watchdogFiles.length > 1" class="log-tabs">
            <button
              v-for="file in watchdogFiles"
              :key="file.name"
              type="button"
              class="log-tab"
              :class="{ active: watchdogActive && watchdogActive.name === file.name }"
              @click="selectWatchdogLog(file.name)"
            >{{ file.name }}</button>
          </div>
          <div v-if="watchdogActive" class="log-meta">
            <span class="mono">{{ watchdogActive.name }}</span>
            <span>{{ formatBytes(watchdogActive.sizeBytes) }} · {{ formatDateTime(watchdogActive.mtime) }}</span>
          </div>
          <div ref="watchdogLogRef" class="log-box">
            <pre v-if="watchdogLogLines.length" class="log-pre">{{ watchdogLogLines.join('\n') }}</pre>
            <div v-else class="log-empty">暂无日志</div>
          </div>
        </div>
      </el-card>
    </div>

    <!-- ======================= 运行队列与进度 ======================= -->
    <div class="section-head">
      <div class="section-title-wrap">
        <h3 class="section-title">运行队列与进度</h3>
        <span class="section-sub">来自 sidecar /status 的实时快照，随概览每 10 秒刷新</span>
      </div>
      <el-tag v-if="sidecarStatus && sidecarStatus.ok" type="success" effect="plain" size="small">sidecar 在线</el-tag>
      <el-tag v-else type="info" effect="plain" size="small">sidecar 离线 · 暂无队列数据</el-tag>
    </div>

    <div class="queue-grid">
      <!-- 重签队列 -->
      <el-card shadow="never" class="runtime-card queue-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><Key /></el-icon>
              <span>重签队列</span>
            </div>
            <el-tag :type="resignStateTag.type" effect="light" round>{{ resignStateTag.text }}</el-tag>
          </div>
        </template>
        <div class="stat-grid">
          <div class="stat-item">
            <span class="stat-label">处理中 / 排队</span>
            <span class="stat-value">{{ resignQ.pending ?? 0 }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">签名缓存</span>
            <span class="stat-value">{{ resignQ.cacheSize ?? '—' }}<em v-if="resignQ.cacheMax"> / {{ resignQ.cacheMax }}</em></span>
          </div>
          <div class="stat-item">
            <span class="stat-label">最近耗时</span>
            <span class="stat-value">{{ resignLast && resignLast.ms !== null && resignLast.ms !== undefined ? resignLast.ms + ' ms' : '—' }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">最近结果</span>
            <span class="stat-value stat-value--sm" :class="resignLastClass">{{ resignLastText }}</span>
          </div>
        </div>
        <div class="queue-sub-head">
          <span>正在处理的请求</span>
          <span class="queue-sub-hint">{{ resignInflight.length }} 条</span>
        </div>
        <el-table :data="resignInflight" size="small" max-height="180" empty-text="当前没有正在处理的重签请求">
          <el-table-column label="帖子 ID" width="110">
            <template #default="{ row }"><span class="mono">{{ row.id ?? '—' }}</span></template>
          </el-table-column>
          <el-table-column label="播放地址尾部" min-width="150">
            <template #default="{ row }"><span class="mono" :title="row.urlTail">{{ row.urlTail || '—' }}</span></template>
          </el-table-column>
          <el-table-column label="已等待" width="100">
            <template #default="{ row }">{{ formatElapsed(row.waitMs) }}</template>
          </el-table-column>
        </el-table>
        <div class="queue-sub-head">
          <span>最近完成记录</span>
          <span class="queue-sub-hint">最多 12 条</span>
        </div>
        <el-table :data="resignRecent" size="small" max-height="220" empty-text="本次 sidecar 启动后暂无重签记录">
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ formatDateTime(row.at) }}</template>
          </el-table-column>
          <el-table-column label="对象" min-width="110">
            <template #default="{ row }"><span class="mono">{{ resignTarget(row) }}</span></template>
          </el-table-column>
          <el-table-column label="结果" width="92">
            <template #default="{ row }">
              <el-tag :type="row.ok ? 'success' : 'danger'" size="small" effect="light">{{ row.ok ? row.count + ' 条' : '失败' }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="耗时" width="84">
            <template #default="{ row }">{{ row.ms !== null && row.ms !== undefined ? row.ms + ' ms' : '—' }}</template>
          </el-table-column>
          <el-table-column label="备注" min-width="120" show-overflow-tooltip>
            <template #default="{ row }">{{ row.error || (row.cached ? '命中缓存' : '新签名') }}</template>
          </el-table-column>
        </el-table>
      </el-card>

      <!-- 详情队列 -->
      <el-card shadow="never" class="runtime-card queue-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><List /></el-icon>
              <span>详情队列</span>
            </div>
            <el-tag :type="detailStateTag.type" effect="light" round>{{ detailStateTag.text }}</el-tag>
          </div>
        </template>
        <div class="stat-grid">
          <div class="stat-item">
            <span class="stat-label">排队等待</span>
            <span class="stat-value">{{ detailQ.pending ?? 0 }}<em v-if="detailQ.maxQueue"> / {{ detailQ.maxQueue }}</em></span>
          </div>
          <div class="stat-item">
            <span class="stat-label">最久等待</span>
            <span class="stat-value">{{ formatElapsed(detailQ.oldestWaitMs) }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">本次完成 / 失败</span>
            <span class="stat-value">{{ detailQ.done ?? 0 }}<em> / {{ detailQ.failed ?? 0 }}</em></span>
          </div>
          <div class="stat-item">
            <span class="stat-label">优先级分布</span>
            <span class="stat-value stat-value--sm">{{ detailPriorityText }}</span>
          </div>
        </div>
        <div class="current-box">
          <div class="current-head">
            <span class="queue-sub-title">当前任务</span>
            <span class="current-elapsed">{{ detailQ.working && detailQ.current ? '已耗时 ' + formatElapsed(detailQ.current.elapsedMs) : '' }}</span>
          </div>
          <template v-if="detailQ.working && detailQ.current">
            <div class="current-main">
              <span class="mono">帖子 #{{ detailQ.current.id }}</span>
              <el-tag :type="priorityTag(detailQ.current.priority).type" size="small" effect="light">{{ priorityTag(detailQ.current.priority).text }}</el-tag>
              <span class="current-hint">抓取正文与图片，单条约 5–15 秒</span>
            </div>
            <el-progress :percentage="100" :indeterminate="true" :duration="2" :show-text="false" :stroke-width="6" />
          </template>
          <div v-else class="current-idle">空闲 —— {{ detailIdleHint }}</div>
        </div>
        <div class="drain-box">
          <div class="current-head">
            <span class="queue-sub-title">后台排空（补正文 / 标签 / 发布时间）</span>
            <el-tag :type="drainStateTag.type" size="small" effect="light">{{ drainStateTag.text }}</el-tag>
          </div>
          <div class="kv-grid">
            <div class="kv"><span class="kv-label">游标</span><span class="kv-value mono">{{ drain.cursor ?? '—' }}</span></div>
            <div class="kv"><span class="kv-label">每批</span><span class="kv-value">{{ drain.batch ?? '—' }} 条</span></div>
            <div class="kv"><span class="kv-label">累计排空</span><span class="kv-value">{{ drain.okTotal ?? 0 }} 条 / {{ drain.batches ?? 0 }} 批</span></div>
            <div class="kv"><span class="kv-label">连续失败</span><span class="kv-value" :class="drain.strikes ? 'result-error' : ''">{{ drain.strikes ?? 0 }}</span></div>
          </div>
          <div v-if="!sidecarStatus" class="drain-now">sidecar 离线，暂无排空状态。</div>
          <div v-else-if="!drain.enabled" class="drain-now">后台排空已禁用（DRAIN_ENABLED=0）</div>
          <div v-else-if="drain.running && drain.current" class="drain-now">
            正在处理：{{ drain.current.wrapped ? '新一轮 · ' : '' }}ID {{ drain.current.firstId }} ~ {{ drain.current.lastId }}（{{ drain.current.count }} 条，已耗时 {{ formatElapsed(drain.current.elapsedMs) }}）
          </div>
          <div v-else-if="drain.backoff" class="drain-now">
            退避中：{{ drain.backoffUntil ? formatDateTime(drain.backoffUntil) : '稍后' }} 后继续
          </div>
          <div v-else-if="detailQ.working || (Number(detailQ.pending) || 0) > 0 || (Number(sidecarStatus.resignPending) || 0) > 0" class="drain-now">
            让路中：详情队列或重签请求优先，队列清空后自动继续。
          </div>
          <div v-else class="drain-now">待命中 —— 每 10 秒检查一次是否有待补的帖子。</div>
          <div v-if="drain.last" class="drain-last">
            最近一批：{{ formatDateTime(drain.last.at) }} · 成功 {{ drain.last.ok ?? 0 }}/{{ drain.last.total ?? 0 }} · 耗时 {{ drain.last.secs ?? '—' }} 秒
            <template v-if="drain.last.cursor"> · 游标到 {{ drain.last.cursor }}</template>
            <template v-if="drain.last.error"> · <span class="result-error">{{ drain.last.error }}</span></template>
          </div>
        </div>
        <div class="queue-sub-head">
          <span>等待中的帖子（按执行顺序）</span>
          <span class="queue-sub-hint">共 {{ detailItems.length }} 条</span>
        </div>
        <el-table :data="detailItems" size="small" max-height="240" empty-text="详情队列为空">
          <el-table-column type="index" label="#" width="52" />
          <el-table-column label="帖子 ID" width="104">
            <template #default="{ row }"><span class="mono">{{ row.id }}</span></template>
          </el-table-column>
          <el-table-column label="优先级" width="88">
            <template #default="{ row }">
              <el-tag :type="priorityTag(row.priority).type" size="small" effect="light">{{ priorityTag(row.priority).text }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="入队时间" width="150">
            <template #default="{ row }">{{ formatDateTime(row.enqueuedAt) }}</template>
          </el-table-column>
          <el-table-column label="已等待" min-width="90">
            <template #default="{ row }">{{ formatElapsed(row.waitMs) }}</template>
          </el-table-column>
        </el-table>
        <div class="queue-sub-head">
          <span>最近完成记录</span>
          <span class="queue-sub-hint">最多 12 条</span>
        </div>
        <el-table :data="detailRecent" size="small" max-height="220" empty-text="本次 sidecar 启动后暂无详情抓取记录">
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ formatDateTime(row.at) }}</template>
          </el-table-column>
          <el-table-column label="帖子" width="96">
            <template #default="{ row }"><span class="mono">{{ row.id }}</span></template>
          </el-table-column>
          <el-table-column label="优先级" width="80">
            <template #default="{ row }">{{ priorityTag(row.priority).text }}</template>
          </el-table-column>
          <el-table-column label="结果" width="76">
            <template #default="{ row }">
              <el-tag :type="row.ok ? 'success' : 'danger'" size="small" effect="light">{{ row.ok ? '成功' : '失败' }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="耗时" width="84">
            <template #default="{ row }">{{ formatDurationSec(row.ms) }}</template>
          </el-table-column>
          <el-table-column label="输出摘要" min-width="150" show-overflow-tooltip>
            <template #default="{ row }"><span class="mono">{{ row.message || '—' }}</span></template>
          </el-table-column>
        </el-table>
      </el-card>

      <!-- 下载队列 -->
      <el-card shadow="never" class="runtime-card queue-card queue-card--wide">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><Download /></el-icon>
              <span>下载队列</span>
            </div>
            <el-tag :type="downloadStateTag.type" effect="light" round>{{ downloadStateTag.text }}</el-tag>
          </div>
        </template>
        <div class="stat-grid stat-grid--6">
          <div class="stat-item">
            <span class="stat-label">排队等待</span>
            <span class="stat-value">{{ downloadQ.pending ?? 0 }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">处理中</span>
            <span class="stat-value">{{ downloadQ.working ? '是' : '否' }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">库内已完成</span>
            <span class="stat-value">{{ formatCount(db.downloadDone) }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">库内下载中</span>
            <span class="stat-value">{{ formatCount(db.downloadRunning) }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">库内失败</span>
            <span class="stat-value" :class="db.downloadError ? 'result-error' : ''">{{ formatCount(db.downloadError) }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">最近一次耗时</span>
            <span class="stat-value">{{ downloadLast && downloadLast.secs !== null && downloadLast.secs !== undefined ? downloadLast.secs + ' 秒' : '—' }}</span>
          </div>
        </div>
        <div class="current-box">
          <div class="current-head">
            <span class="queue-sub-title">当前下载</span>
            <span class="current-elapsed">{{ downloadQ.current ? '已耗时 ' + formatElapsed(downloadQ.current.elapsedMs) : '' }}</span>
          </div>
          <template v-if="downloadQ.current">
            <div class="current-main">
              <span class="mono">帖子 #{{ downloadQ.current.id }}</span>
              <span class="current-sep">·</span>
              <span>第 {{ (downloadQ.current.index || 0) + 1 }} 段（{{ downloadQ.current.index > 0 ? 'v' + (downloadQ.current.index + 1) + '.mp4' : 'video.mp4' }}）</span>
              <el-tag size="small" effect="light" type="primary">{{ downloadQ.current.phase || '处理中' }}</el-tag>
              <span v-if="downloadQ.current.durationSec" class="current-hint">视频时长 {{ formatUptime(downloadQ.current.durationSec) }}</span>
            </div>
            <el-progress :percentage="downloadPercent" :indeterminate="downloadIndeterminate" :duration="2" :show-text="!downloadIndeterminate" :stroke-width="10" />
          </template>
          <div v-else class="current-idle">空闲 —— 没有正在进行的下载任务</div>
        </div>
        <div class="queue-sub-head">
          <span>排队中的下载（按顺序）</span>
          <span class="queue-sub-hint">共 {{ downloadItems.length }} 条</span>
        </div>
        <el-table :data="downloadItems" size="small" max-height="200" empty-text="下载队列为空">
          <el-table-column type="index" label="#" width="52" />
          <el-table-column label="帖子 ID" width="120">
            <template #default="{ row }"><span class="mono">{{ row.id }}</span></template>
          </el-table-column>
          <el-table-column label="分段" width="100">
            <template #default="{ row }">第 {{ (row.index || 0) + 1 }} 段</template>
          </el-table-column>
          <el-table-column label="输出文件" min-width="180">
            <template #default="{ row }"><code class="path-text">{{ downloadFileName(row) }}</code></template>
          </el-table-column>
        </el-table>
        <div class="queue-sub-head">
          <span>最近下载记录</span>
          <span class="queue-sub-hint">最多 12 条</span>
        </div>
        <el-table :data="downloadRecent" size="small" max-height="220" empty-text="本次 sidecar 启动后暂无下载记录">
          <el-table-column label="时间" width="150">
            <template #default="{ row }">{{ formatDateTime(row.at) }}</template>
          </el-table-column>
          <el-table-column label="帖子" width="96">
            <template #default="{ row }"><span class="mono">{{ row.id }}</span></template>
          </el-table-column>
          <el-table-column label="分段" width="86">
            <template #default="{ row }">第 {{ (row.index || 0) + 1 }} 段</template>
          </el-table-column>
          <el-table-column label="结果" width="76">
            <template #default="{ row }">
              <el-tag :type="row.ok ? 'success' : 'danger'" size="small" effect="light">{{ row.ok ? '完成' : '失败' }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="大小" width="88">
            <template #default="{ row }">{{ row.sizeMb ? row.sizeMb + ' MB' : '—' }}</template>
          </el-table-column>
          <el-table-column label="耗时" width="84">
            <template #default="{ row }">{{ row.secs !== null && row.secs !== undefined ? row.secs + ' 秒' : '—' }}</template>
          </el-table-column>
          <el-table-column label="文件 / 错误" min-width="200" show-overflow-tooltip>
            <template #default="{ row }"><span class="mono">{{ row.message || '—' }}</span></template>
          </el-table-column>
        </el-table>
      </el-card>
    </div>

    <!-- ======================= 后台定时任务 / 服务器 / 本机服务 ======================= -->
    <div class="section-head">
      <div class="section-title-wrap">
        <h3 class="section-title">后台定时任务 · 服务器 · 本机服务</h3>
        <span class="section-sub">定时任务来自 sidecar /status，服务器与本机服务由 Java 后端实时采集</span>
      </div>
    </div>

    <div class="runtime-grid">
      <el-card shadow="never" class="runtime-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><AlarmClock /></el-icon>
              <span>后台定时任务</span>
            </div>
            <span class="card-hint">{{ sidecarStatus ? 'sidecar 调度' : 'sidecar 离线' }}</span>
          </div>
        </template>
        <el-table :data="taskRows" size="small" empty-text="sidecar 离线，暂无任务数据">
          <el-table-column label="任务" min-width="140">
            <template #default="{ row }">
              <div class="task-cell">
                <span class="task-name">{{ row.name }}</span>
                <span class="task-desc">{{ row.desc }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="88">
            <template #default="{ row }">
              <el-tag :type="row.tag.type" size="small" effect="light">{{ row.tag.text }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="周期" width="70">
            <template #default="{ row }">{{ row.every || '—' }}</template>
          </el-table-column>
          <el-table-column label="上次开始" width="150">
            <template #default="{ row }">{{ formatDateTime(row.startAt) }}</template>
          </el-table-column>
          <el-table-column label="耗时" width="84">
            <template #default="{ row }">{{ row.durationMs !== null && row.durationMs !== undefined ? formatDurationSec(row.durationMs) : '—' }}</template>
          </el-table-column>
          <el-table-column label="最近结果" min-width="180" show-overflow-tooltip>
            <template #default="{ row }"><span class="mono">{{ row.message || '—' }}</span></template>
          </el-table-column>
        </el-table>
      </el-card>

      <el-card shadow="never" class="runtime-card">
        <template #header>
          <div class="card-head">
            <div class="card-title">
              <el-icon class="card-icon"><Cpu /></el-icon>
              <span>服务器与数据概览</span>
            </div>
            <span class="card-hint">Java 后端实时采集</span>
          </div>
        </template>
        <el-descriptions :column="descColumns" border size="small" label-width="104px" class="runtime-desc">
          <el-descriptions-item label="主机名">{{ systemInfo.hostname || '—' }}</el-descriptions-item>
          <el-descriptions-item label="操作系统">{{ systemInfo.os || '—' }}</el-descriptions-item>
          <el-descriptions-item label="Java">{{ systemInfo.javaVersion || '—' }}</el-descriptions-item>
          <el-descriptions-item label="JVM PID">{{ systemInfo.jvmPid ?? '—' }}</el-descriptions-item>
          <el-descriptions-item label="JVM 运行时长">{{ systemInfo.jvmUptimeSec !== undefined ? formatUptime(systemInfo.jvmUptimeSec) : '—' }}</el-descriptions-item>
          <el-descriptions-item label="堆内存">{{ heapText }}</el-descriptions-item>
          <el-descriptions-item label="CPU">{{ cpuText }}</el-descriptions-item>
          <el-descriptions-item label="系统内存">{{ memorySummaryText }}</el-descriptions-item>
          <el-descriptions-item label="数据盘" :span="fullSpan">{{ diskText }}</el-descriptions-item>
          <el-descriptions-item label="数据目录" :span="fullSpan">
            <code class="path-text">{{ systemInfo.home || '—' }}</code>
          </el-descriptions-item>
        </el-descriptions>

        <div class="queue-sub-head">
          <span>帖子数据（tool_web_post）</span>
          <span class="queue-sub-hint">{{ db.at ? '统计于 ' + formatDateTime(db.at) : 'sidecar 未连接' }}</span>
        </div>
        <div class="stat-grid stat-grid--4">
          <div class="stat-item">
            <span class="stat-label">帖子总数</span>
            <span class="stat-value">{{ formatCount(db.totalPosts) }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">已抓详情</span>
            <span class="stat-value">{{ formatCount(db.hasDetail) }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">待抓详情</span>
            <span class="stat-value" :class="db.pendingDetail ? 'stat-warn' : ''">{{ formatCount(db.pendingDetail) }}</span>
          </div>
          <div class="stat-item">
            <span class="stat-label">有视频</span>
            <span class="stat-value">{{ formatCount(db.videoPosts) }}</span>
          </div>
        </div>
        <el-descriptions :column="1" border size="small" label-width="140px" class="runtime-desc data-desc">
          <el-descriptions-item label="死链（已停抓）">{{ formatCount(db.deadLinks) }}</el-descriptions-item>
          <el-descriptions-item label="最新入库帖子">{{ formatDateTime(db.latestCreatedAt) }}</el-descriptions-item>
          <el-descriptions-item label="最近更新时间">{{ formatDateTime(db.latestUpdatedAt) }}</el-descriptions-item>
        </el-descriptions>
      </el-card>
    </div>

    <el-card shadow="never" class="runtime-card">
      <template #header>
        <div class="card-head">
          <div class="card-title">
            <el-icon class="card-icon"><Connection /></el-icon>
            <span>本机服务运行状态</span>
          </div>
          <span class="card-hint">netstat + tasklist 实时探测{{ servicesCheckedAt ? ' · ' + formatDateTime(servicesCheckedAt) : '' }}</span>
        </div>
      </template>
      <el-table :data="serviceRows" size="small" empty-text="后端未返回服务列表">
        <el-table-column label="服务" width="150">
          <template #default="{ row }">
            <div class="task-cell">
              <span class="task-name">{{ row.name }}</span>
              <span class="task-desc">{{ row.key }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="96">
          <template #default="{ row }">
            <el-tag :type="row.listening ? 'success' : 'danger'" size="small" effect="light">{{ row.listening ? '监听中' : '未监听' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="端口" width="78">
          <template #default="{ row }"><span class="mono">{{ row.port ?? '—' }}</span></template>
        </el-table-column>
        <el-table-column label="PID" width="88">
          <template #default="{ row }"><span class="mono">{{ row.pid ?? '—' }}</span></template>
        </el-table-column>
        <el-table-column label="进程" width="110">
          <template #default="{ row }"><span class="mono">{{ row.processName || '—' }}</span></template>
        </el-table-column>
        <el-table-column label="内存" width="96">
          <template #default="{ row }">{{ row.memoryMb !== null && row.memoryMb !== undefined ? formatMegabytes(row.memoryMb) : '—' }}</template>
        </el-table-column>
        <el-table-column label="职责" min-width="170">
          <template #default="{ row }">{{ row.role || '—' }}</template>
        </el-table-column>
        <el-table-column label="访问地址" min-width="170">
          <template #default="{ row }">
            <a v-if="row.url" class="service-link" :href="row.url" target="_blank" rel="noopener">{{ row.url }}</a>
            <span v-else>—</span>
          </template>
        </el-table-column>
      </el-table>
      <div class="service-foot">
        <span v-if="watchdog && watchdog.guardStop" class="result-error">自愈已暂停（data/.guard-stop 存在），缺失的服务不会被自动拉起。</span>
        <span v-else>QToolsWatchdog 每 5 分钟巡检 3307 / 6379 / 8080 / 80 / 8765 / 11434 端口，缺位自动拉起。</span>
      </div>
    </el-card>
  </div>
</template>

<script setup>
import {
  disableWatchdog,
  enableWatchdog,
  getRuntimeLogs,
  getRuntimeOverview,
  registerWatchdog,
  restartSidecar,
  runWatchdog,
  startSidecar,
  stopSidecar
} from '@/api/monitor/runtime'
import {
  describeError,
  formatBytes,
  formatCount,
  formatDateTime,
  formatDurationSec,
  formatElapsed,
  formatLatency,
  formatMegabytes,
  formatTaskResult,
  formatUptime,
  taskResultTone
} from './format'

defineOptions({ name: 'MonitorRuntime' })

const { proxy } = getCurrentInstance()

const LOG_LINES = 100
const REFRESH_INTERVAL = 10000

const CONFIRM_STOP = '确定停止 8765 重签 sidecar 吗？停止后，后端播放请求或已启用的 QToolsWatchdog 会自动将其重新拉起。'
const CONFIRM_RESTART = '确定重启 8765 重签 sidecar 吗？重启期间重签服务会短暂中断；后端播放请求或已启用的 QToolsWatchdog 会自动将其拉起。'
const CONFIRM_WATCHDOG_RUN = '确定立即执行一次 QToolsWatchdog 巡检吗？将按当前根路径检查并拉起缺失的服务。'
const CONFIRM_WATCHDOG_ENABLE = '确定启用 QToolsWatchdog 计划任务吗？启用后将按既定周期自动巡检并拉起缺失的服务。'
const CONFIRM_WATCHDOG_DISABLE = '确定禁用 QToolsWatchdog 计划任务吗？禁用后不再自动巡检，已停止的 sidecar 也不会被自动拉起。'
const CONFIRM_WATCHDOG_REGISTER = '确定使用当前根路径注册 QToolsWatchdog 计划任务吗？将覆盖现有注册，重新注册为每 5 分钟以隐藏方式运行的任务。'

const overview = ref(null)
const autoRefresh = ref(true)
const refreshing = ref(false)
const actionLoading = ref('')
const errorMsg = ref('')
const logsError = ref('')
const lastRefreshAt = ref('')
const sidecarLogs = ref([])
const watchdogLogs = ref([])
const sidecarActiveFile = ref('')
const watchdogActiveFile = ref('')
const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1440)
const sidecarLogRef = ref(null)
const watchdogLogRef = ref(null)

let timer = null
let refreshSeq = 0
let unmounted = false

const descColumns = computed(() => (viewportWidth.value < 768 ? 1 : 2))
const fullSpan = computed(() => descColumns.value)

const sidecar = computed(() => (overview.value && overview.value.sidecar) || null)
const sidecarStatus = computed(() => (sidecar.value && sidecar.value.status) || null)
const watchdog = computed(() => (overview.value && overview.value.watchdog) || null)

/* ------------------------------ sidecar ------------------------------ */

const sidecarTag = computed(() => {
  const s = sidecar.value
  if (!s) return { type: 'info', text: '—' }
  if (!s.running) return { type: 'info', text: '未运行' }
  if (s.reachable) return { type: 'success', text: '运行中 · 可访问' }
  return { type: 'warning', text: '端口监听 · 不可访问' }
})

const latencyText = computed(() => (sidecar.value ? formatLatency(sidecar.value.latencyMs) : '—'))

const pidText = computed(() => {
  const s = sidecar.value
  if (!s) return '—'
  if (s.pid !== null && s.pid !== undefined && s.pid !== '') return s.pid
  const pid = sidecarStatus.value && sidecarStatus.value.pid
  return pid !== null && pid !== undefined && pid !== '' ? pid : '—'
})

const memoryText = computed(() => (sidecar.value ? formatMegabytes(sidecar.value.memoryMb) : '—'))
const chromeText = computed(() => (sidecar.value ? formatCount(sidecar.value.chromeCount) : '—'))
const uptimeText = computed(() => (sidecarStatus.value ? formatUptime(sidecarStatus.value.uptimeSec) : '—'))
const startedAtText = computed(() => (sidecarStatus.value ? formatDateTime(sidecarStatus.value.startedAt) : '—'))

const healthText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return st.ok ? '正常' : '异常'
})
const healthClass = computed(() => {
  const st = sidecarStatus.value
  if (!st) return ''
  return st.ok ? 'result-ok' : 'result-error'
})

const browserText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return st.browserConnected ? '已连接' : '未连接'
})

const refreshTaskText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  const parts = [st.refreshing ? '刷新中' : '空闲']
  if (st.refreshMinutes !== null && st.refreshMinutes !== undefined) parts.push('刷新周期 ' + st.refreshMinutes + ' 分钟')
  if (st.rssPollMinutes !== null && st.rssPollMinutes !== undefined) parts.push('RSS 轮询 ' + st.rssPollMinutes + ' 分钟')
  return parts.join(' · ')
})

const resignQueueText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return '待处理 ' + formatCount(st.resignPending) + ' · 缓存 ' + formatCount(st.resignCache)
})

function formatWorking(value) {
  if (value === null || value === undefined) return '—'
  return value ? '是' : '否'
}

const detailQueueText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return '待处理 ' + formatCount(st.detailPending) + ' · 处理中 ' + formatWorking(st.detailWorking)
})

const downloadQueueText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  return '待处理 ' + formatCount(st.downloadPending) + ' · 处理中 ' + formatWorking(st.downloadWorking)
})

const runtimeEnvText = computed(() => {
  const st = sidecarStatus.value
  if (!st) return '—'
  const parts = []
  if (st.service) parts.push('服务 ' + st.service)
  if (st.node) parts.push('Node ' + st.node)
  return parts.length ? parts.join(' · ') : '—'
})

const canStartSidecar = computed(() => !!sidecar.value && !sidecar.value.running)
const canStopSidecar = computed(() => !!sidecar.value && !!sidecar.value.running)
const canRestartSidecar = computed(() => !!sidecar.value && !!sidecar.value.running)

const sidecarFiles = computed(() => (Array.isArray(sidecarLogs.value) ? sidecarLogs.value : []))
const sidecarActive = computed(() => {
  const files = sidecarFiles.value
  if (!files.length) return null
  return files.find((file) => file && file.name === sidecarActiveFile.value) || files[0]
})
const sidecarLogLines = computed(() => {
  const lines = sidecarActive.value && sidecarActive.value.lines
  return Array.isArray(lines) ? lines : []
})

/* ------------------------------ watchdog ------------------------------ */

const watchdogTag = computed(() => {
  const wd = watchdog.value
  if (!wd) return { type: 'info', text: '—' }
  if (!wd.registered) {
    const prefix = wd.state && wd.state !== 'Unknown' ? ' · ' + wd.state : ''
    return { type: 'info', text: '未注册' + prefix }
  }
  const suffix = wd.state ? ' · ' + wd.state : ''
  return wd.enabled
    ? { type: 'success', text: '已启用' + suffix }
    : { type: 'warning', text: '已禁用' + suffix }
})

const registerStateText = computed(() => {
  const wd = watchdog.value
  if (!wd) return '—'
  if (!wd.registered) return '未注册'
  return wd.enabled ? '已注册 · 已启用' : '已注册 · 已禁用'
})

const lastResultText = computed(() => (watchdog.value ? formatTaskResult(watchdog.value.lastTaskResult) : '—'))
const lastResultTone = computed(() => (watchdog.value ? taskResultTone(watchdog.value.lastTaskResult) : ''))
const lastResultClass = computed(() => (lastResultTone.value ? 'result-' + lastResultTone.value : ''))
const registerLabel = computed(() => (watchdog.value && watchdog.value.registered ? '重新注册' : '注册任务'))
const watchdogActions = computed(() => {
  const actions = watchdog.value && watchdog.value.actions
  return Array.isArray(actions) ? actions : []
})

const canRunWatchdog = computed(() => !!watchdog.value && !!watchdog.value.registered && !!watchdog.value.enabled)
const canEnableWatchdog = computed(() => !!watchdog.value && !!watchdog.value.registered && !watchdog.value.enabled)
const canDisableWatchdog = computed(() => !!watchdog.value && !!watchdog.value.registered && !!watchdog.value.enabled)

const watchdogFiles = computed(() => (Array.isArray(watchdogLogs.value) ? watchdogLogs.value : []))
const watchdogActive = computed(() => {
  const files = watchdogFiles.value
  if (!files.length) return null
  return files.find((file) => file && file.name === watchdogActiveFile.value) || files[0]
})
const watchdogLogLines = computed(() => {
  const lines = watchdogActive.value && watchdogActive.value.lines
  return Array.isArray(lines) ? lines : []
})

/* ------------------------------ 队列与遥测 ------------------------------ */

const EMPTY_QUEUES = { resign: {}, detail: {}, download: {} }
const queues = computed(() => (sidecarStatus.value && sidecarStatus.value.queues) || EMPTY_QUEUES)
const tasks = computed(() => (sidecarStatus.value && sidecarStatus.value.tasks) || {})
const db = computed(() => (sidecarStatus.value && sidecarStatus.value.db) || {})
const systemInfo = computed(() => (overview.value && overview.value.system) || {})
const services = computed(() => (overview.value && overview.value.services) || {})
const serviceRows = computed(() => (Array.isArray(services.value.items) ? services.value.items : []))
const servicesCheckedAt = computed(() => services.value.checkedAt || null)

const PRIORITY_LABELS = {
  open: { type: 'danger', text: '点开' },
  view: { type: 'primary', text: '预取' },
  bg: { type: 'info', text: '后台' }
}
function priorityTag(p) {
  return PRIORITY_LABELS[p] || { type: 'info', text: p || '—' }
}

/* 重签队列 */
const resignQ = computed(() => queues.value.resign || {})
const resignInflight = computed(() => (Array.isArray(resignQ.value.inflight) ? resignQ.value.inflight : []))
const resignRecent = computed(() => (Array.isArray(resignQ.value.recent) ? resignQ.value.recent : []))
const resignLast = computed(() => resignQ.value.last || null)
const resignLastText = computed(() => {
  const l = resignLast.value
  if (!l) return '—'
  return l.ok ? '成功 · ' + l.count + ' 条' : '失败'
})
const resignLastClass = computed(() => {
  const l = resignLast.value
  if (!l) return ''
  return l.ok ? 'result-ok' : 'result-error'
})
const resignStateTag = computed(() => {
  if (!sidecarStatus.value) return { type: 'info', text: 'sidecar 离线' }
  const p = Number(resignQ.value.pending) || 0
  return p > 0 ? { type: 'warning', text: '处理中 ' + p } : { type: 'success', text: '空闲' }
})
function resignTarget(row) {
  if (!row) return '—'
  if (row.id !== null && row.id !== undefined && row.id !== '') return '#' + row.id
  return '…' + (row.urlTail || '')
}

/* 详情队列 */
const detailQ = computed(() => queues.value.detail || {})
const detailItems = computed(() => (Array.isArray(detailQ.value.items) ? detailQ.value.items : []))
const detailRecent = computed(() => (Array.isArray(detailQ.value.recent) ? detailQ.value.recent : []))
const detailCounts = computed(() => detailQ.value.counts || {})
const detailPriorityText = computed(() => {
  const c = detailCounts.value
  return '点开 ' + (c.open || 0) + ' · 预取 ' + (c.view || 0) + ' · 后台 ' + (c.bg || 0)
})
const drain = computed(() => detailQ.value.drain || {})
const detailStateTag = computed(() => {
  if (!sidecarStatus.value) return { type: 'info', text: 'sidecar 离线' }
  if (detailQ.value.working) return { type: 'primary', text: '抓取中' }
  const p = Number(detailQ.value.pending) || 0
  return p > 0 ? { type: 'warning', text: '排队 ' + p } : { type: 'success', text: '空闲' }
})
const detailIdleHint = computed(() => {
  if (!sidecarStatus.value) return '等待 sidecar 恢复'
  if (sidecarStatus.value.refreshing) return '定时刷新进行中，结束后自动继续'
  if ((Number(detailQ.value.pending) || 0) > 0) return '即将开始下一个任务'
  return '队列为空'
})
const drainStateTag = computed(() => {
  const d = drain.value
  if (!sidecarStatus.value) return { type: 'info', text: '未知' }
  if (!d.enabled) return { type: 'info', text: '已禁用' }
  if (d.running) return { type: 'primary', text: '排空中' }
  if (d.backoff) return { type: 'danger', text: '退避中' }
  return { type: 'success', text: '待命' }
})

/* 下载队列 */
const downloadQ = computed(() => queues.value.download || {})
const downloadItems = computed(() => (Array.isArray(downloadQ.value.items) ? downloadQ.value.items : []))
const downloadRecent = computed(() => (Array.isArray(downloadQ.value.recent) ? downloadQ.value.recent : []))
const downloadLast = computed(() => downloadQ.value.last || null)
const downloadPercent = computed(() => {
  const c = downloadQ.value.current
  const n = Number(c && c.percent)
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0
})
const downloadIndeterminate = computed(() => {
  const c = downloadQ.value.current
  return !c || c.phase !== '下载中'
})
const downloadStateTag = computed(() => {
  if (!sidecarStatus.value) return { type: 'info', text: 'sidecar 离线' }
  if (downloadQ.value.working) return { type: 'primary', text: '下载中' }
  const p = Number(downloadQ.value.pending) || 0
  return p > 0 ? { type: 'warning', text: '排队 ' + p } : { type: 'success', text: '空闲' }
})
function downloadFileName(row) {
  if (!row) return '—'
  const idx = Number(row.index) || 0
  return (idx > 0 ? 'v' + (idx + 1) + '.mp4' : 'video.mp4') + '（帖子 #' + row.id + '）'
}

/* 后台定时任务 */
const taskRows = computed(() => {
  if (!sidecarStatus.value) return []
  const t = tasks.value
  const rf = t.refresh || {}
  const rs = t.rss || {}
  const ra = t.ratios || {}
  const cs = t.chromeSweep || {}
  const stateTag = (running, ok) => {
    if (running) return { type: 'primary', text: '运行中' }
    if (ok === true) return { type: 'success', text: '成功' }
    if (ok === false) return { type: 'danger', text: '失败' }
    return { type: 'info', text: '未运行' }
  }
  const rows = []
  rows.push({
    key: 'refresh',
    name: rf.lastQuick ? '全量刷新（quick）' : '全量刷新',
    desc: '归档 / 分类页抓取新帖（浏览器）',
    tag: stateTag(rf.running, rf.lastOk),
    every: rf.everyMinutes ? rf.everyMinutes + ' 分' : '—',
    startAt: rf.lastStartAt || null,
    durationMs: rf.durationMs || null,
    message: rf.lastMessage || ''
  })
  rows.push({
    key: 'rss',
    name: 'RSS 增量探测',
    desc: '每轮最多 10 条，命中即入详情队列',
    tag: stateTag(rs.running, rs.lastOk),
    every: rs.everyMinutes ? rs.everyMinutes + ' 分' : '—',
    startAt: rs.lastStartAt || null,
    durationMs: rs.durationMs || null,
    message: (rs.lastSummary || '') + (Array.isArray(rs.lastIds) && rs.lastIds.length ? ' · 新 ID ' + rs.lastIds.length + ' 条' : '')
  })
  rows.push({
    key: 'ratios',
    name: '宽高比探测',
    desc: 'ffprobe 补齐 video_ratios（每轮最多 3 条）',
    tag: stateTag(ra.running, null),
    every: (ra.everyMinutes || 2) + ' 分',
    startAt: ra.lastAt || null,
    durationMs: null,
    message: ra.lastId ? '最近处理帖子 #' + ra.lastId : '尚无记录'
  })
  rows.push({
    key: 'chromeSweep',
    name: '孤儿 Chrome 清扫',
    desc: '清理失去父进程的 Playwright Chrome',
    tag: cs.lastAt ? { type: 'success', text: '已运行' } : { type: 'info', text: '待运行' },
    every: (cs.everyMinutes || 10) + ' 分',
    startAt: cs.lastAt || null,
    durationMs: null,
    message: cs.lastAt ? '最近清扫 ' + formatDateTime(cs.lastAt) : '尚未运行'
  })
  return rows
})

/* 服务器与数据 */
const heapText = computed(() => {
  const s = systemInfo.value
  if (s.heapUsedMb === undefined) return '—'
  const parts = ['已用 ' + formatMegabytes(s.heapUsedMb)]
  if (s.heapTotalMb !== undefined) parts.push('已分配 ' + formatMegabytes(s.heapTotalMb))
  if (s.heapMaxMb !== undefined) parts.push('上限 ' + formatMegabytes(s.heapMaxMb))
  return parts.join(' · ')
})
const cpuText = computed(() => {
  const s = systemInfo.value
  if (s.cpuCount === undefined) return '—'
  const load = s.cpuLoad !== null && s.cpuLoad !== undefined ? Number(s.cpuLoad).toFixed(1) + '%' : '—'
  return s.cpuCount + ' 核 · 负载 ' + load
})
const memorySummaryText = computed(() => {
  const s = systemInfo.value
  if (s.memTotalMb === undefined) return '—'
  const pct = s.memUsedPercent !== null && s.memUsedPercent !== undefined ? s.memUsedPercent + '%' : '—'
  return formatMegabytes(s.memUsedMb) + ' / ' + formatMegabytes(s.memTotalMb) + '（' + pct + '）'
})
const diskText = computed(() => {
  const d = systemInfo.value.disk
  if (!d) return '—'
  const drive = d.drive ? d.drive + ' ' : ''
  return drive + '剩余 ' + (d.freeGb ?? '—') + ' GB / 共 ' + (d.totalGb ?? '—') + ' GB · 已用 ' + (d.usedPercent ?? '—') + '%'
})

watch(sidecarFiles, (files) => {
  if (!files.length) return
  if (!files.some((file) => file && file.name === sidecarActiveFile.value)) {
    sidecarActiveFile.value = files[0].name
  }
})

watch(watchdogFiles, (files) => {
  if (!files.length) return
  if (!files.some((file) => file && file.name === watchdogActiveFile.value)) {
    watchdogActiveFile.value = files[0].name
  }
})

/* ------------------------------ 日志滚动与切换 ------------------------------ */

function scrollBoxToBottom(el) {
  if (el) el.scrollTop = el.scrollHeight
}

async function scrollLogsToBottom() {
  await nextTick()
  if (unmounted) return
  scrollBoxToBottom(sidecarLogRef.value)
  scrollBoxToBottom(watchdogLogRef.value)
}

function selectSidecarLog(name) {
  sidecarActiveFile.value = name || ''
}

function selectWatchdogLog(name) {
  watchdogActiveFile.value = name || ''
}

watch(sidecarActiveFile, async () => {
  await nextTick()
  scrollBoxToBottom(sidecarLogRef.value)
})

watch(watchdogActiveFile, async () => {
  await nextTick()
  scrollBoxToBottom(watchdogLogRef.value)
})

/* ------------------------------ 数据刷新 ------------------------------ */

function applyLogResult(result, target, fallbackMsg) {
  if (result.status === 'fulfilled') {
    const data = result.value && result.value.data
    target.value = data && Array.isArray(data.files) ? data.files : []
    return ''
  }
  return fallbackMsg + '：' + describeError(result.reason, '请求失败')
}

async function refreshAll() {
  const seq = ++refreshSeq
  refreshing.value = true

  const [overviewRes, sidecarRes, watchdogRes] = await Promise.allSettled([
    getRuntimeOverview(),
    getRuntimeLogs('sidecar', LOG_LINES),
    getRuntimeLogs('watchdog', LOG_LINES)
  ])

  // 已有更新的刷新在途或页面已卸载：丢弃本次结果，避免旧响应覆盖新数据
  if (unmounted || seq !== refreshSeq) return

  const sidecarLogError = applyLogResult(sidecarRes, sidecarLogs, 'sidecar 日志加载失败')
  const watchdogLogError = applyLogResult(watchdogRes, watchdogLogs, 'watchdog 日志加载失败')
  logsError.value = [sidecarLogError, watchdogLogError].filter(Boolean).join('；')

  if (overviewRes.status === 'fulfilled') {
    const data = overviewRes.value && overviewRes.value.data
    if (data) {
      overview.value = data
      errorMsg.value = ''
      lastRefreshAt.value = formatDateTime(data.serverTime || new Date())
    } else {
      errorMsg.value = '运行状态接口未返回数据，请稍后重试'
    }
  } else {
    errorMsg.value = '获取运行状态失败：' + describeError(overviewRes.reason, '请检查后端服务与网络连接')
  }

  refreshing.value = false
  await scrollLogsToBottom()
}

function stopTimer() {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

function startTimer() {
  stopTimer()
  timer = setInterval(() => {
    if (autoRefresh.value && !refreshing.value && !actionLoading.value && !unmounted) {
      refreshAll()
    }
  }, REFRESH_INTERVAL)
}

function onAutoRefreshChange(val) {
  stopTimer()
  if (val) {
    startTimer()
    if (!refreshing.value && !actionLoading.value) refreshAll()
  }
}

function onResize() {
  viewportWidth.value = window.innerWidth
}

/* ------------------------------ 操作 ------------------------------ */

async function askConfirm(message, title) {
  try {
    await proxy.$modal.confirm(message, title || '系统提示')
    return true
  } catch (err) {
    return false
  }
}

async function executeAction(key, requestFn, options = {}) {
  if (actionLoading.value) return
  if (options.confirm) {
    const agreed = await askConfirm(options.confirm, options.title)
    // 确认框打开期间可能已有其它操作在途，二次校验防止并发提交
    if (!agreed || actionLoading.value) return
  }
  actionLoading.value = key
  try {
    const res = await requestFn()
    proxy.$modal.msgSuccess((res && res.msg) || '操作成功')
  } catch (err) {
    console.warn('[运行状态] 操作失败：' + key, err)
  } finally {
    try {
      // 不论成功失败都刷新一次状态，避免界面停留在旧状态
      if (!unmounted) await refreshAll()
    } finally {
      actionLoading.value = ''
    }
  }
}

function handleSidecarStart() {
  return executeAction('sidecar:start', startSidecar, { title: '启动 sidecar' })
}

function handleSidecarStop() {
  return executeAction('sidecar:stop', stopSidecar, { title: '停止 sidecar', confirm: CONFIRM_STOP })
}

function handleSidecarRestart() {
  return executeAction('sidecar:restart', restartSidecar, { title: '重启 sidecar', confirm: CONFIRM_RESTART })
}

function handleWatchdogRun() {
  return executeAction('watchdog:run', runWatchdog, { title: '立即巡检', confirm: CONFIRM_WATCHDOG_RUN })
}

function handleWatchdogEnable() {
  return executeAction('watchdog:enable', enableWatchdog, { title: '启用计划任务', confirm: CONFIRM_WATCHDOG_ENABLE })
}

function handleWatchdogDisable() {
  return executeAction('watchdog:disable', disableWatchdog, { title: '禁用计划任务', confirm: CONFIRM_WATCHDOG_DISABLE })
}

function handleWatchdogRegister() {
  return executeAction('watchdog:register', registerWatchdog, { title: '注册计划任务', confirm: CONFIRM_WATCHDOG_REGISTER })
}

onMounted(() => {
  window.addEventListener('resize', onResize)
  startTimer()
  refreshAll()
})

onBeforeUnmount(() => {
  unmounted = true
  refreshSeq += 1
  stopTimer()
  window.removeEventListener('resize', onResize)
})
</script>

<style scoped>
.runtime-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.page-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 20px;
}

.page-head__main {
  min-width: 240px;
}

.page-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--el-text-color-primary);
}

.page-desc {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 12px;
}

.toolbar__auto {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.toolbar-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.toolbar-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.refresh-state {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.refresh-loading {
  color: var(--el-color-primary);
}

.page-alert {
  margin: 0;
}

.alert-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
  width: 100%;
}

.runtime-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}

@media (max-width: 1200px) {
  .runtime-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.runtime-card {
  border-radius: 10px;
}

.runtime-card :deep(.el-card__header) {
  padding: 12px 16px;
}

.runtime-card :deep(.el-card__body) {
  padding: 16px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.card-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.card-icon {
  font-size: 18px;
  color: var(--el-color-primary);
}

.card-role {
  margin: 0 0 12px;
  padding: 8px 10px;
  font-size: 12.5px;
  line-height: 1.65;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border-left: 3px solid var(--el-color-primary-light-5);
  border-radius: 4px;
}

.card-role__label {
  display: inline-block;
  margin-right: 6px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.card-alert {
  margin-bottom: 12px;
}

.runtime-desc :deep(.el-descriptions__label) {
  color: var(--el-text-color-secondary);
  font-weight: 400;
}

.runtime-desc :deep(.el-descriptions__content) {
  word-break: break-word;
}

.guard-note {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.path-text {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}

.last-line {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
  color: var(--el-text-color-regular);
}

.action-item + .action-item {
  margin-top: 4px;
}

.result-ok {
  color: var(--el-color-success);
  font-weight: 600;
}

.result-running {
  color: var(--el-color-primary);
  font-weight: 600;
}

.result-muted {
  color: var(--el-text-color-secondary);
}

.result-error {
  color: var(--el-color-danger);
  font-weight: 600;
}

.card-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 14px;
}

.card-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.action-hint {
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-placeholder);
}

.log-section {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.log-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}

.log-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.log-sub {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.log-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}

.log-tab {
  padding: 4px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-regular);
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.5;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background-color 0.15s;
}

.log-tab:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-5);
}

.log-tab.active {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  font-weight: 600;
}

.log-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.log-meta .mono {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  color: var(--el-text-color-regular);
}

.log-box {
  box-sizing: border-box;
  height: 260px;
  max-height: 260px;
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
}

.log-pre {
  margin: 0;
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-wrap: anywhere;
}

.log-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  font-size: 13px;
  color: var(--el-text-color-placeholder);
}

@media (max-width: 768px) {
  .log-box {
    height: 220px;
    max-height: 220px;
  }
}

/* ------------------------------ 队列 / 任务 / 服务 ------------------------------ */
.section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-top: 4px;
}
.section-title-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 12px;
  min-width: 200px;
}
.section-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.section-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.queue-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}
@media (max-width: 1200px) {
  .queue-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .stat-grid--6 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.queue-card {
  min-width: 0;
  border-radius: 10px;
}
.queue-card--wide {
  grid-column: 1 / -1;
}
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}
.stat-grid--6 {
  grid-template-columns: repeat(6, minmax(0, 1fr));
}
.stat-grid--4 {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
@media (max-width: 768px) {
  .stat-grid,
  .stat-grid--6 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.stat-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.stat-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.stat-value {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--el-text-color-primary);
  font-variant-numeric: tabular-nums;
  word-break: break-word;
}
.stat-value em {
  font-style: normal;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.stat-value--sm {
  font-size: 13px;
  font-weight: 500;
}
.stat-warn {
  color: var(--el-color-warning);
}
.queue-sub-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin: 12px 0 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.queue-sub-hint {
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-placeholder);
}
.mono {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 12px;
  word-break: break-all;
}
.queue-sub-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.current-box,
.drain-box {
  margin: 4px 0;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.drain-box {
  background: var(--el-fill-color-light);
}
.current-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.current-elapsed {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-variant-numeric: tabular-nums;
}
.current-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-bottom: 8px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.current-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.current-sep {
  color: var(--el-text-color-placeholder);
}
.current-idle {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.kv-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px 10px;
  margin-bottom: 8px;
}
@media (max-width: 768px) {
  .kv-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.kv {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.kv-label {
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
}
.kv-value {
  font-size: 13px;
  color: var(--el-text-color-primary);
  font-variant-numeric: tabular-nums;
}
.drain-now {
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}
.drain-last {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
  word-break: break-word;
}
.card-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.task-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.task-name {
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.task-desc {
  font-size: 11.5px;
  line-height: 1.4;
  color: var(--el-text-color-secondary);
}
.data-desc {
  margin-top: 4px;
}
.service-link {
  color: var(--el-color-primary);
  text-decoration: none;
  word-break: break-all;
}
.service-link:hover {
  text-decoration: underline;
}
.service-foot {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
</style>
