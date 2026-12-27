<template>
  <div class="app-container runtime-page">
    <div class="page-head">
      <div class="page-head__main">
        <h2 class="page-title">运行状态</h2>
        <p class="page-desc">实时查看 8765 侧车与 QToolsWatchdog 的运行情况、重签 / 详情 / 下载队列、后台定时任务、服务器与数据以及本机各服务状态；可启停 / 重启 sidecar、立即巡检、启用 / 禁用与重新注册看门狗任务。</p>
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

    <!-- 顶部总览 KPI -->
    <div class="kpi-card">
      <div class="kpi-item">
        <span class="kpi-label">8765 侧车</span>
        <div class="kpi-value kpi-value--tag"><el-tag :type="sidecarTag.type" effect="light" size="small" round>{{ sidecarTag.text }}</el-tag></div>
        <span class="kpi-sub">{{ pidText !== '—' ? 'PID ' + pidText : '未运行' }} · 延迟 {{ latencyText }}</span>
      </div>
      <div class="kpi-item">
        <span class="kpi-label">QToolsWatchdog</span>
        <div class="kpi-value kpi-value--tag"><el-tag :type="watchdogTag.type" effect="light" size="small" round>{{ watchdogTag.text }}</el-tag></div>
        <span class="kpi-sub">上次结果：{{ lastResultText }}</span>
      </div>
      <div class="kpi-item">
        <span class="kpi-label">本机服务</span>
        <div class="kpi-value">{{ onlineServices }}<em> / {{ serviceRows.length }} 在线</em></div>
        <span class="kpi-sub">{{ servicesCheckedAt ? '最近探测 ' + formatDateTime(servicesCheckedAt) : '尚无探测数据' }}</span>
      </div>
      <div class="kpi-item">
        <span class="kpi-label">详情抓取</span>
        <div class="kpi-value">{{ detailQ.pending ?? 0 }}<em> 条队列</em></div>
        <span class="kpi-sub">待抓积压 {{ formatCount(db.pendingDetail) }} · {{ drain.running ? '排空中' : (drain.backoff ? '退避中' : '排空待命') }}</span>
      </div>
      <div class="kpi-item">
        <span class="kpi-label">下载队列</span>
        <div class="kpi-value">{{ downloadQ.pending ?? 0 }}<em> 条等待</em></div>
        <span class="kpi-sub">{{ downloadQ.working ? '下载中' : '空闲' }} · 库内失败 {{ formatCount(db.downloadError) }}</span>
      </div>
      <div class="kpi-item">
        <span class="kpi-label">帖子总数</span>
        <div class="kpi-value">{{ formatCount(db.totalPosts) }}</div>
        <span class="kpi-sub">待抓详情 {{ formatCount(db.pendingDetail) }} · 有视频 {{ formatCount(db.videoPosts) }}</span>
      </div>
    </div>

    <!-- 侧车 / 看门狗 -->
    <div class="runtime-grid">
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
        <p class="card-role"><strong class="card-role__label">作用</strong>本机 Node 侧车（127.0.0.1:8765）：m3u8 重签（纯 HTTP 优先、浏览器兜底）、详情预取、源站刷新、RSS 轮询与视频下载。播放签名默认由 Java 后端直连完成，不依赖本服务。</p>
        <el-alert v-if="sidecar && sidecar.error" class="card-alert" :type="sidecar.running ? 'warning' : 'error'" :title="'sidecar 异常：' + sidecar.error" :closable="false" show-icon />
        <el-descriptions :column="descColumns" border size="small" label-width="112px" class="runtime-desc">
          <el-descriptions-item label="监听端口">{{ sidecar && sidecar.port !== null && sidecar.port !== undefined ? sidecar.port : '—' }}</el-descriptions-item>
          <el-descriptions-item label="延迟">{{ latencyText }}</el-descriptions-item>
          <el-descriptions-item label="PID">{{ pidText }}</el-descriptions-item>
          <el-descriptions-item label="内存">{{ memoryText }}</el-descriptions-item>
          <el-descriptions-item label="Chrome 子进程">{{ chromeText }}</el-descriptions-item>
          <el-descriptions-item label="运行时长">{{ uptimeText }}</el-descriptions-item>
          <el-descriptions-item label="浏览器连接">{{ browserText }}</el-descriptions-item>
          <el-descriptions-item label="接口健康"><span :class="healthClass">{{ healthText }}</span></el-descriptions-item>
          <el-descriptions-item label="启动时间">{{ startedAtText }}</el-descriptions-item>
          <el-descriptions-item label="运行环境">{{ runtimeEnvText }}</el-descriptions-item>
          <el-descriptions-item label="日志文件" :span="fullSpan"><code class="path-text">{{ (sidecar && sidecar.logFile) || '—' }}</code></el-descriptions-item>
        </el-descriptions>
        <div class="card-actions">
          <el-button type="success" plain icon="VideoPlay" :disabled="!canStartSidecar || !!actionLoading" :loading="actionLoading === 'sidecar:start'" v-hasPermi="['monitor:runtime:operate']" @click="handleSidecarStart">启动</el-button>
          <el-button type="danger" plain icon="VideoPause" :disabled="!canStopSidecar || !!actionLoading" :loading="actionLoading === 'sidecar:stop'" v-hasPermi="['monitor:runtime:operate']" @click="handleSidecarStop">停止</el-button>
          <el-button type="warning" plain icon="Refresh" :disabled="!canRestartSidecar || !!actionLoading" :loading="actionLoading === 'sidecar:restart'" v-hasPermi="['monitor:runtime:operate']" @click="handleSidecarRestart">重启</el-button>
          <span class="action-hint">停止或重启后，后端播放请求或已启用的 watchdog 会自动拉起 sidecar。</span>
        </div>
      </el-card>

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
        <p class="card-role"><strong class="card-role__label">作用</strong>Windows 计划任务每 5 分钟巡检 3307 MySQL、6379 Redis、8080 后端、80 nginx、8765 侧车、11434 Ollama，缺位时自动拉起；清理孤儿 Playwright Chrome，并按需运行补日期泵。存在 data/.guard-stop 时暂停自愈。</p>
        <el-alert v-if="watchdog && watchdog.error" class="card-alert" type="warning" :title="'watchdog 异常：' + watchdog.error" :closable="false" show-icon />
        <el-descriptions :column="descColumns" border size="small" label-width="112px" class="runtime-desc">
          <el-descriptions-item label="计划任务名"><code class="path-text">{{ (watchdog && watchdog.taskName) || '—' }}</code></el-descriptions-item>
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
          <el-descriptions-item label="注册状态">{{ registerStateText }}</el-descriptions-item>
          <el-descriptions-item label="日志大小">{{ formatBytes(watchdog && watchdog.logSizeBytes) }}</el-descriptions-item>
          <el-descriptions-item label="最近日志写入">{{ formatDateTime(watchdog && watchdog.lastLogAt) }}</el-descriptions-item>
          <el-descriptions-item label="日志路径" :span="fullSpan"><code class="path-text">{{ (watchdog && watchdog.logFile) || '—' }}</code></el-descriptions-item>
          <el-descriptions-item label="任务动作" :span="fullSpan">
            <template v-if="watchdogActions.length">
              <div v-for="(act, index) in watchdogActions" :key="index" class="action-item"><code class="path-text">{{ act }}</code></div>
            </template>
            <span v-else>—</span>
          </el-descriptions-item>
        </el-descriptions>
        <div class="card-actions">
          <el-button type="primary" plain icon="CaretRight" :disabled="!canRunWatchdog || !!actionLoading" :loading="actionLoading === 'watchdog:run'" v-hasPermi="['monitor:runtime:operate']" @click="handleWatchdogRun">立即巡检</el-button>
          <el-button type="success" plain icon="CircleCheck" :disabled="!canEnableWatchdog || !!actionLoading" :loading="actionLoading === 'watchdog:enable'" v-hasPermi="['monitor:runtime:operate']" @click="handleWatchdogEnable">启用</el-button>
          <el-button type="warning" plain icon="SwitchButton" :disabled="!canDisableWatchdog || !!actionLoading" :loading="actionLoading === 'watchdog:disable'" v-hasPermi="['monitor:runtime:operate']" @click="handleWatchdogDisable">禁用</el-button>
          <el-button type="primary" plain icon="Plus" :disabled="!!actionLoading" :loading="actionLoading === 'watchdog:register'" v-hasPermi="['monitor:runtime:operate']" @click="handleWatchdogRegister">{{ registerLabel }}</el-button>
        </div>
      </el-card>
    </div>

    <!-- 队列与进度 -->
    <el-card shadow="never" class="runtime-card queue-card">
      <template #header>
        <div class="card-head">
          <div class="card-title">
            <el-icon class="card-icon"><List /></el-icon>
            <span>队列与进度</span>
          </div>
          <div class="card-head__right">
            <span class="card-hint">重签来自 Java 后端实时遥测，详情 / 下载来自 sidecar /status，每 10 秒刷新</span>
            <el-tag v-if="sidecarStatus && sidecarStatus.ok" type="success" effect="plain" size="small">sidecar 在线</el-tag>
            <el-tag v-else type="info" effect="plain" size="small">sidecar 离线</el-tag>
          </div>
        </div>
      </template>
      <el-tabs v-model="activeQueue" class="queue-tabs">
        <el-tab-pane name="detail">
          <template #label><span class="queue-tab-label">详情队列</span><span v-if="(detailQ.pending || 0) > 0" class="queue-tab-count">{{ detailQ.pending }}</span></template>
          <div class="stat-grid stat-grid--6">
            <div class="stat-item"><span class="stat-label">页面队列等待 / 上限</span><span class="stat-value">{{ detailQ.pending ?? 0 }}<em v-if="detailQ.maxQueue"> / {{ detailQ.maxQueue }}</em></span></div>
            <div class="stat-item"><span class="stat-label">数据库待抓积压</span><span class="stat-value" :class="db.pendingDetail ? 'stat-warn' : ''">{{ formatCount(db.pendingDetail) }}</span></div>
            <div class="stat-item"><span class="stat-label">后台排空累计</span><span class="stat-value">{{ formatCount(drain.okTotal) }}<em> 条 / {{ drain.batches ?? 0 }} 批</em></span></div>
            <div class="stat-item"><span class="stat-label">最久等待</span><span class="stat-value">{{ formatElapsed(detailQ.oldestWaitMs) }}</span></div>
            <div class="stat-item"><span class="stat-label">本次队列完成 / 失败</span><span class="stat-value">{{ detailQ.done ?? 0 }}<em> / {{ detailQ.failed ?? 0 }}</em></span></div>
            <div class="stat-item"><span class="stat-label">优先级分布</span><span class="stat-value stat-value--sm">{{ detailPriorityText }}</span></div>
          </div>
          <div class="scope-tip">「队列」只统计页面点开 / 刷到触发的预取请求（上限 {{ detailQ.maxQueue ?? 200 }} 条），等待表与「当前任务」也只反映这些；数据库里 {{ formatCount(db.pendingDetail) }} 条待抓不在这里，由右侧「后台排空」按游标逐批处理（每批 {{ drain.batch ?? 24 }} 条，结果见下方「最近完成记录」的排空批次行）。</div>
          <div v-if="backfillInfo" class="scope-tip scope-tip--backfill">图文顺序回填（带图旧帖按源站顺序重抓）：已完成 {{ formatCount(backfillInfo.done) }} / {{ formatCount(backfillInfo.total) }} · 剩余 {{ formatCount(backfillInfo.remaining) }} · 失败 {{ backfillInfo.failed }} · 队列中 {{ backfillInfo.queued }}<template v-if="backfillInfo.finished"> · 已全部完成</template><template v-else-if="backfillInfo.waiting"> · 排队回填任务在后台排空清完待抓后自动继续（每轮 4 条，点开 / 翻页优先）</template></div>
          <div class="queue-cols">
            <div class="current-box">
              <div class="current-head">
                <span class="queue-sub-title">当前任务</span>
                <span class="current-elapsed">{{ detailQ.working && detailQ.current ? '已耗时 ' + formatElapsed(detailQ.current.elapsedMs) : '' }}</span>
              </div>
              <template v-if="detailQ.working && detailQ.current">
                <div class="current-main">
                  <div class="post-cell post-cell--current">
                    <el-image v-if="detailQ.current.cover" class="post-cover" :src="detailQ.current.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                    <div v-else class="post-cover post-cover--empty">无图</div>
                    <div class="post-main">
                      <span class="post-title" :title="detailQ.current.title || ''">{{ detailQ.current.title || '（无标题）' }}</span>
                      <span class="post-sub mono">#{{ detailQ.current.id }} · <el-tag :type="priorityTag(detailQ.current.priority).type" size="small" effect="light">{{ priorityTag(detailQ.current.priority).text }}</el-tag> 抓取正文与图片，单条约 5–15 秒</span>
                    </div>
                  </div>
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
              <template v-else-if="drain.running && drain.current">
                <div class="drain-now">正在处理：{{ drain.current.wrapped ? '新一轮 · ' : '' }}ID {{ drain.current.firstId }} ~ {{ drain.current.lastId }}（{{ drain.current.count }} 条，已耗时 {{ formatElapsed(drain.current.elapsedMs) }}）</div>
                <el-progress :percentage="100" :indeterminate="true" :duration="2" :show-text="false" :stroke-width="6" />
              </template>
              <div v-else-if="drain.backoff" class="drain-now">退避中：{{ drain.backoffUntil ? formatDateTime(drain.backoffUntil) : '稍后' }} 后继续</div>
              <div v-else-if="sidecarStatus.refreshing" class="drain-now">刷新让路中：定时刷新进行中，源站阶段结束后自动开始排空。</div>
              <div v-else-if="detailQ.working || (Number(detailQ.pending) || 0) > 0 || (Number(sidecarStatus.resignPending) || 0) > 0" class="drain-now">让路中：详情队列或重签请求优先，队列清空后自动继续。</div>
              <div v-else class="drain-now">待命中 —— 每 10 秒检查一次是否有待补的帖子。</div>
              <div v-if="drain.last" class="drain-last">
                最近一批：{{ formatDateTime(drain.last.at) }} · <template v-if="drain.last.firstId">ID {{ drain.last.firstId }} ~ {{ drain.last.lastId }}（{{ drain.last.count }} 条） · </template>成功 {{ drain.last.ok ?? 0 }}/{{ drain.last.total ?? 0 }} · 耗时 {{ drain.last.secs ?? '—' }} 秒
                <template v-if="drain.last.cursor"> · 游标到 {{ drain.last.cursor }}</template>
                <template v-if="drain.last.error"> · <span class="result-error">{{ drain.last.error }}</span></template>
              </div>
            </div>
          </div>
          <div class="queue-sub-head">
            <span>等待中的帖子（按执行顺序）</span>
            <span class="queue-sub-hint">共 {{ detailItems.length }} 条</span>
          </div>
          <el-table :data="detailItems" size="small" max-height="320" empty-text="详情队列为空">
            <el-table-column type="index" label="#" width="48" />
            <el-table-column label="帖子" min-width="320">
              <template #default="{ row }">
                <div class="post-cell">
                  <el-image v-if="row.cover" class="post-cover" :src="row.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                  <div v-else class="post-cover post-cover--empty">无图</div>
                  <div class="post-main">
                    <span class="post-title" :title="row.title || ''">{{ row.title || '（无标题）' }}</span>
                    <span class="post-sub mono">#{{ row.id }}</span>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="优先级" width="88"><template #default="{ row }"><el-tag :type="priorityTag(row.priority).type" size="small" effect="light">{{ priorityTag(row.priority).text }}</el-tag></template></el-table-column>
            <el-table-column label="入队时间" width="150"><template #default="{ row }">{{ formatDateTime(row.enqueuedAt) }}</template></el-table-column>
            <el-table-column label="已等待" width="90"><template #default="{ row }">{{ formatElapsed(row.waitMs) }}</template></el-table-column>
          </el-table>
          <div class="queue-sub-head"><span>最近完成记录（队列任务 + 排空批次）</span><span class="queue-sub-hint">最多 12 条</span></div>
          <el-table :data="detailRecent" size="small" max-height="260" empty-text="本次 sidecar 启动后暂无详情抓取记录">
            <el-table-column label="时间" width="150"><template #default="{ row }">{{ formatDateTime(row.at) }}</template></el-table-column>
            <el-table-column label="帖子 / 批次" min-width="300">
              <template #default="{ row }">
                <div v-if="row.kind === 'drain'" class="post-cell post-cell--batch">
                  <span class="batch-badge">排空</span>
                  <div class="post-main">
                    <span class="post-title mono">ID {{ row.firstId }} ~ {{ row.lastId }}（{{ row.count }} 条）</span>
                    <span class="post-sub">后台排空批次 · 游标到 {{ row.cursor }}{{ row.wrapped ? ' · 新一轮' : '' }}</span>
                  </div>
                </div>
                <div v-else class="post-cell">
                  <el-image v-if="row.cover" class="post-cover" :src="row.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                  <div v-else class="post-cover post-cover--empty">无图</div>
                  <div class="post-main">
                    <span class="post-title" :title="row.title || ''">{{ row.title || '（无标题）' }}</span>
                    <span class="post-sub mono">#{{ row.id }}</span>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="类型 / 优先级" width="96"><template #default="{ row }"><el-tag v-if="row.kind === 'drain'" type="info" size="small" effect="light">排空</el-tag><span v-else>{{ priorityTag(row.priority).text }}</span></template></el-table-column>
            <el-table-column label="结果" width="76"><template #default="{ row }"><el-tag :type="row.ok ? 'success' : 'danger'" size="small" effect="light">{{ row.ok ? '成功' : '失败' }}</el-tag></template></el-table-column>
            <el-table-column label="耗时" width="84"><template #default="{ row }">{{ formatDurationSec(row.ms) }}</template></el-table-column>
            <el-table-column label="输出摘要" min-width="170" show-overflow-tooltip><template #default="{ row }"><span class="mono">{{ row.message || '—' }}</span></template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane name="resign">
          <template #label><span class="queue-tab-label">重签队列</span><span v-if="(resignQ.pending || 0) > 0" class="queue-tab-count">{{ resignQ.pending }}</span></template>
          <div class="stat-grid stat-grid--5">
            <div class="stat-item"><span class="stat-label">处理中 / 排队</span><span class="stat-value">{{ resignQ.pending ?? resignInflight.length }}</span></div>
            <div class="stat-item"><span class="stat-label">本次成功 / 失败</span><span class="stat-value">{{ resignDoneText }}</span></div>
            <div class="stat-item"><span class="stat-label">签名缓存</span><span class="stat-value">{{ resignQ.cacheSize ?? '—' }}<em v-if="resignQ.cacheMax"> / {{ resignQ.cacheMax }}</em></span></div>
            <div class="stat-item"><span class="stat-label">最近耗时</span><span class="stat-value">{{ resignLast && resignLast.ms !== null && resignLast.ms !== undefined ? resignLast.ms + ' ms' : '—' }}</span></div>
            <div class="stat-item"><span class="stat-label">最近结果</span><span class="stat-value stat-value--sm" :class="resignLastClass">{{ resignLastText }}</span></div>
          </div>
          <div class="scope-tip">{{ resignScopeText }}</div>
          <div v-if="warmInfo" class="drain-box warm-box">
            <div class="queue-sub-head warm-head">
              <span class="warm-title-line"><span class="queue-sub-title">空闲预热重签</span><el-tag :type="warmInfo.tag.type" size="small" effect="light">{{ warmInfo.tag.text }}</el-tag></span>
              <span class="queue-sub-hint">{{ warmInfo.intervalText }}一轮 · 由 Java 后端定时执行</span>
            </div>
            <div class="warm-desc">{{ warmInfo.desc }}</div>
            <div class="kv-grid">
              <div class="kv"><span class="kv-label">累计轮次</span><span class="kv-value">{{ warmInfo.rounds }} 轮 · {{ warmInfo.stateText }}</span></div>
              <div class="kv"><span class="kv-label">累计 新签 / 缓存命中 / 失败</span><span class="kv-value">{{ warmInfo.fresh }} / {{ warmInfo.cached }} / {{ warmInfo.failed }}</span></div>
              <div class="kv"><span class="kv-label">最近一轮</span><span class="kv-value" :title="warmInfo.lastTitle">{{ warmInfo.lastAtText }}</span></div>
              <div class="kv"><span class="kv-label">失败退避中</span><span class="kv-value">{{ warmInfo.backoff }} 条</span></div>
            </div>
            <div class="drain-last">{{ warmInfo.lastText }}</div>
          </div>
          <div class="queue-sub-head"><span>正在处理的请求</span><span class="queue-sub-hint">{{ resignInflight.length }} 条</span></div>
          <el-table :data="resignInflight" size="small" max-height="240" empty-text="当前没有正在处理的重签请求">
            <el-table-column label="帖子" min-width="300">
              <template #default="{ row }">
                <div v-if="row.cover || row.title" class="post-cell">
                  <el-image v-if="row.cover" class="post-cover" :src="row.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                  <div v-else class="post-cover post-cover--empty">无图</div>
                  <div class="post-main">
                    <span class="post-title" :title="row.title || ''">{{ row.title || '（无标题）' }}</span>
                    <span class="post-sub mono">{{ row.id ? '#' + row.id : '…' + (row.urlTail || '') }}</span>
                  </div>
                </div>
                <span v-else class="mono">{{ resignTarget(row) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="分段 / 地址尾部" min-width="160"><template #default="{ row }"><span class="mono" :title="row.urlTail">{{ row.index !== null && row.index !== undefined ? '第 ' + row.index + ' 段' : (row.urlTail || '—') }}</span></template></el-table-column>
            <el-table-column label="已等待" width="90"><template #default="{ row }">{{ formatElapsed(row.waitMs) }}</template></el-table-column>
          </el-table>
          <div class="queue-sub-head"><span>最近完成记录</span><span class="queue-sub-hint">最多 12 条</span></div>
          <el-table :data="resignRecent" size="small" max-height="280" :empty-text="resignEmptyText">
            <el-table-column label="时间" width="150"><template #default="{ row }">{{ formatDateTime(row.at) }}</template></el-table-column>
            <el-table-column label="帖子" min-width="280">
              <template #default="{ row }">
                <div v-if="row.cover || row.title" class="post-cell">
                  <el-image v-if="row.cover" class="post-cover" :src="row.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                  <div v-else class="post-cover post-cover--empty">无图</div>
                  <div class="post-main">
                    <span class="post-title" :title="row.title || ''">{{ row.title || '（无标题）' }}</span>
                    <span class="post-sub mono">{{ row.id ? '#' + row.id : '…' + (row.urlTail || '') }}</span>
                  </div>
                </div>
                <span v-else class="mono">{{ resignTarget(row) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="结果" width="92"><template #default="{ row }"><el-tag :type="row.ok ? 'success' : 'danger'" size="small" effect="light">{{ row.ok ? row.count + ' 条' : '失败' }}</el-tag></template></el-table-column>
            <el-table-column label="耗时" width="84"><template #default="{ row }">{{ row.ms !== null && row.ms !== undefined ? row.ms + ' ms' : '—' }}</template></el-table-column>
            <el-table-column label="备注" min-width="150" show-overflow-tooltip><template #default="{ row }">{{ row.error || (row.cached ? '命中缓存' : '新签名') }}</template></el-table-column>
          </el-table>
        </el-tab-pane>

        <el-tab-pane name="download">
          <template #label><span class="queue-tab-label">下载队列</span><span v-if="(downloadQ.pending || 0) > 0" class="queue-tab-count">{{ downloadQ.pending }}</span></template>
          <div class="stat-grid stat-grid--6">
            <div class="stat-item"><span class="stat-label">排队等待</span><span class="stat-value">{{ downloadQ.pending ?? 0 }}</span></div>
            <div class="stat-item"><span class="stat-label">处理中</span><span class="stat-value">{{ downloadQ.working ? '是' : '否' }}</span></div>
            <div class="stat-item"><span class="stat-label">库内已完成</span><span class="stat-value">{{ formatCount(db.downloadDone) }}</span></div>
            <div class="stat-item"><span class="stat-label">库内下载中</span><span class="stat-value">{{ formatCount(db.downloadRunning) }}</span></div>
            <div class="stat-item"><span class="stat-label">库内失败</span><span class="stat-value" :class="db.downloadError ? 'result-error' : ''">{{ formatCount(db.downloadError) }}</span></div>
            <div class="stat-item"><span class="stat-label">最近一次耗时</span><span class="stat-value">{{ downloadLast && downloadLast.secs !== null && downloadLast.secs !== undefined ? downloadLast.secs + ' 秒' : '—' }}</span></div>
          </div>
          <div class="current-box">
            <div class="current-head">
              <span class="queue-sub-title">当前下载</span>
              <span class="current-elapsed">{{ downloadQ.current ? '已耗时 ' + formatElapsed(downloadQ.current.elapsedMs) : '' }}</span>
            </div>
            <template v-if="downloadQ.current">
              <div class="current-main">
                <div class="post-cell post-cell--current">
                  <el-image v-if="downloadQ.current.cover" class="post-cover" :src="downloadQ.current.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                  <div v-else class="post-cover post-cover--empty">无图</div>
                  <div class="post-main">
                    <span class="post-title" :title="downloadQ.current.title || ''">{{ downloadQ.current.title || '（无标题）' }}</span>
                    <span class="post-sub mono">#{{ downloadQ.current.id }} · 第 {{ (downloadQ.current.index || 0) + 1 }} 段（{{ downloadQ.current.index > 0 ? 'v' + (downloadQ.current.index + 1) + '.mp4' : 'video.mp4' }}）</span>
                  </div>
                </div>
                <el-tag size="small" effect="light" type="primary">{{ downloadQ.current.phase || '处理中' }}</el-tag>
                <span v-if="downloadQ.current.durationSec" class="current-hint">视频时长 {{ formatUptime(downloadQ.current.durationSec) }}</span>
              </div>
              <el-progress :percentage="downloadPercent" :indeterminate="downloadIndeterminate" :duration="2" :show-text="!downloadIndeterminate" :stroke-width="10" />
            </template>
            <div v-else class="current-idle">空闲 —— 没有正在进行的下载任务</div>
          </div>
          <div class="queue-sub-head"><span>排队中的下载（按顺序）</span><span class="queue-sub-hint">共 {{ downloadItems.length }} 条</span></div>
          <el-table :data="downloadItems" size="small" max-height="300" empty-text="下载队列为空">
            <el-table-column type="index" label="#" width="48" />
            <el-table-column label="帖子" min-width="300">
              <template #default="{ row }">
                <div class="post-cell">
                  <el-image v-if="row.cover" class="post-cover" :src="row.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                  <div v-else class="post-cover post-cover--empty">无图</div>
                  <div class="post-main">
                    <span class="post-title" :title="row.title || ''">{{ row.title || '（无标题）' }}</span>
                    <span class="post-sub mono">#{{ row.id }}</span>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="分段" width="90"><template #default="{ row }">第 {{ (row.index || 0) + 1 }} 段</template></el-table-column>
            <el-table-column label="输出文件" min-width="180"><template #default="{ row }"><code class="path-text">{{ downloadFileName(row) }}</code></template></el-table-column>
          </el-table>
          <div class="queue-sub-head"><span>最近下载记录</span><span class="queue-sub-hint">最多 12 条</span></div>
          <el-table :data="downloadRecent" size="small" max-height="280" empty-text="本次 sidecar 启动后暂无下载记录">
            <el-table-column label="时间" width="150"><template #default="{ row }">{{ formatDateTime(row.at) }}</template></el-table-column>
            <el-table-column label="帖子" min-width="280">
              <template #default="{ row }">
                <div class="post-cell">
                  <el-image v-if="row.cover" class="post-cover" :src="row.cover" fit="cover"><template #error><div class="post-cover__empty">无图</div></template></el-image>
                  <div v-else class="post-cover post-cover--empty">无图</div>
                  <div class="post-main">
                    <span class="post-title" :title="row.title || ''">{{ row.title || '（无标题）' }}</span>
                    <span class="post-sub mono">#{{ row.id }}</span>
                  </div>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="分段" width="80"><template #default="{ row }">第 {{ (row.index || 0) + 1 }} 段</template></el-table-column>
            <el-table-column label="结果" width="76"><template #default="{ row }"><el-tag :type="row.ok ? 'success' : 'danger'" size="small" effect="light">{{ row.ok ? '完成' : '失败' }}</el-tag></template></el-table-column>
            <el-table-column label="大小" width="84"><template #default="{ row }">{{ row.sizeMb ? row.sizeMb + ' MB' : '—' }}</template></el-table-column>
            <el-table-column label="耗时" width="78"><template #default="{ row }">{{ row.secs !== null && row.secs !== undefined ? row.secs + ' 秒' : '—' }}</template></el-table-column>
            <el-table-column label="文件 / 错误" min-width="160" show-overflow-tooltip><template #default="{ row }"><span class="mono">{{ row.message || '—' }}</span></template></el-table-column>
          </el-table>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <!-- 后台定时任务 + 服务器与数据 -->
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
          <el-table-column label="任务" min-width="150">
            <template #default="{ row }">
              <div class="task-cell">
                <span class="task-name">{{ row.name }}</span>
                <span class="task-desc">{{ row.desc }}</span>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="状态" width="84"><template #default="{ row }"><el-tag :type="row.tag.type" size="small" effect="light">{{ row.tag.text }}</el-tag></template></el-table-column>
          <el-table-column label="周期" width="60"><template #default="{ row }">{{ row.every || '—' }}</template></el-table-column>
          <el-table-column label="上次开始" width="140"><template #default="{ row }">{{ formatDateTime(row.startAt) }}</template></el-table-column>
          <el-table-column label="耗时" width="76"><template #default="{ row }">{{ row.durationMs !== null && row.durationMs !== undefined ? formatDurationSec(row.durationMs) : '—' }}</template></el-table-column>
          <el-table-column label="最近结果" min-width="140" show-overflow-tooltip><template #default="{ row }"><span class="mono">{{ row.message || '—' }}</span></template></el-table-column>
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
        <el-descriptions :column="descColumns" border size="small" label-width="96px" class="runtime-desc">
          <el-descriptions-item label="主机名">{{ systemInfo.hostname || '—' }}</el-descriptions-item>
          <el-descriptions-item label="操作系统">{{ systemInfo.os || '—' }}</el-descriptions-item>
          <el-descriptions-item label="Java">{{ systemInfo.javaVersion || '—' }}</el-descriptions-item>
          <el-descriptions-item label="JVM PID">{{ systemInfo.jvmPid ?? '—' }}</el-descriptions-item>
          <el-descriptions-item label="JVM 运行时长">{{ systemInfo.jvmUptimeSec !== undefined ? formatUptime(systemInfo.jvmUptimeSec) : '—' }}</el-descriptions-item>
          <el-descriptions-item label="堆内存">{{ heapText }}</el-descriptions-item>
          <el-descriptions-item label="CPU">{{ cpuText }}</el-descriptions-item>
          <el-descriptions-item label="系统内存">{{ memorySummaryText }}</el-descriptions-item>
          <el-descriptions-item label="数据盘" :span="fullSpan">{{ diskText }}</el-descriptions-item>
          <el-descriptions-item label="数据目录" :span="fullSpan"><code class="path-text">{{ systemInfo.home || '—' }}</code></el-descriptions-item>
        </el-descriptions>
        <div class="db-block">
          <div class="queue-sub-head">
            <span>帖子数据（tool_web_post）</span>
            <span class="queue-sub-hint">{{ db.at ? '统计于 ' + formatDateTime(db.at) : 'sidecar 未连接' }}</span>
          </div>
          <div class="stat-grid stat-grid--4">
            <div class="stat-item"><span class="stat-label">帖子总数</span><span class="stat-value">{{ formatCount(db.totalPosts) }}</span></div>
            <div class="stat-item"><span class="stat-label">已抓详情</span><span class="stat-value">{{ formatCount(db.hasDetail) }}</span></div>
            <div class="stat-item"><span class="stat-label">待抓详情</span><span class="stat-value" :class="db.pendingDetail ? 'stat-warn' : ''">{{ formatCount(db.pendingDetail) }}</span></div>
            <div class="stat-item"><span class="stat-label">有视频</span><span class="stat-value">{{ formatCount(db.videoPosts) }}</span></div>
          </div>
          <div class="db-meta">
            <span>死链（已停抓）<b>{{ formatCount(db.deadLinks) }}</b></span>
            <span>最新入库 <b>{{ formatDateTime(db.latestCreatedAt) }}</b></span>
            <span>最近更新 <b>{{ formatDateTime(db.latestUpdatedAt) }}</b></span>
          </div>
        </div>
      </el-card>
    </div>

    <!-- 本机服务 -->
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
        <el-table-column label="服务" width="140">
          <template #default="{ row }">
            <div class="task-cell">
              <span class="task-name">{{ row.name }}</span>
              <span class="task-desc">{{ row.key }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="88"><template #default="{ row }"><el-tag :type="row.listening ? 'success' : 'danger'" size="small" effect="light">{{ row.listening ? '监听中' : '未监听' }}</el-tag></template></el-table-column>
        <el-table-column label="端口" width="72"><template #default="{ row }"><span class="mono">{{ row.port ?? '—' }}</span></template></el-table-column>
        <el-table-column label="PID" width="82"><template #default="{ row }"><span class="mono">{{ row.pid ?? '—' }}</span></template></el-table-column>
        <el-table-column label="进程" width="140"><template #default="{ row }"><span class="mono">{{ row.processName || '—' }}</span></template></el-table-column>
        <el-table-column label="内存" width="88"><template #default="{ row }">{{ row.memoryMb !== null && row.memoryMb !== undefined ? formatMegabytes(row.memoryMb) : '—' }}</template></el-table-column>
        <el-table-column label="职责" min-width="180"><template #default="{ row }">{{ row.role || '—' }}</template></el-table-column>
        <el-table-column label="访问地址" min-width="170"><template #default="{ row }"><a v-if="row.url" class="service-link" :href="row.url" target="_blank" rel="noopener">{{ row.url }}</a><span v-else>—</span></template></el-table-column>
      </el-table>
      <div class="service-foot">
        <span v-if="watchdog && watchdog.guardStop" class="result-error">自愈已暂停（data/.guard-stop 存在），缺失的服务不会被自动拉起。</span>
        <span v-else>QToolsWatchdog 每 5 分钟巡检 3307 / 6379 / 8080 / 80 / 8765 / 11434 端口，缺位自动拉起。</span>
      </div>
    </el-card>

    <!-- 运行日志 -->
    <el-card shadow="never" class="runtime-card logs-card">
      <template #header>
        <div class="card-head">
          <div class="card-title">
            <el-icon class="card-icon"><Document /></el-icon>
            <span>运行日志</span>
          </div>
          <div class="log-actions">
            <div class="seg">
              <button type="button" class="seg-btn" :class="{ active: logSource === 'sidecar' }" @click="switchLogSource('sidecar')">sidecar</button>
              <button type="button" class="seg-btn" :class="{ active: logSource === 'watchdog' }" @click="switchLogSource('watchdog')">watchdog</button>
            </div>
            <el-button link type="primary" size="small" @click="toggleLogs">{{ logsOpen ? '收起日志' : '展开日志' }}</el-button>
          </div>
        </div>
      </template>
      <div v-if="logSource === 'sidecar'">
        <div v-if="!logsOpen" class="log-preview mono">{{ logPreviewText }}</div>
        <template v-else>
          <div class="log-head"><span class="log-title">sidecar 最近日志</span><span class="log-sub">最多 {{ LOG_LINES }} 行 · 只读</span></div>
          <div v-if="sidecarFiles.length > 1" class="log-tabs">
            <button v-for="file in sidecarFiles" :key="file.name" type="button" class="log-tab" :class="{ active: sidecarActive && sidecarActive.name === file.name }" @click="selectSidecarLog(file.name)">{{ file.name }}</button>
          </div>
          <div v-if="sidecarActive" class="log-meta"><span class="mono">{{ sidecarActive.name }}</span><span>{{ formatBytes(sidecarActive.sizeBytes) }} · {{ formatDateTime(sidecarActive.mtime) }}</span></div>
          <div ref="sidecarLogRef" class="log-box">
            <pre v-if="sidecarLogLines.length" class="log-pre">{{ sidecarLogLines.join('\n') }}</pre>
            <div v-else class="log-empty">暂无日志</div>
          </div>
        </template>
      </div>
      <div v-else>
        <div v-if="!logsOpen" class="log-preview mono">{{ logPreviewText }}</div>
        <template v-else>
          <div class="log-head"><span class="log-title">watchdog 最近日志</span><span class="log-sub">最多 {{ LOG_LINES }} 行 · 只读</span></div>
          <div v-if="watchdogFiles.length > 1" class="log-tabs">
            <button v-for="file in watchdogFiles" :key="file.name" type="button" class="log-tab" :class="{ active: watchdogActive && watchdogActive.name === file.name }" @click="selectWatchdogLog(file.name)">{{ file.name }}</button>
          </div>
          <div v-if="watchdogActive" class="log-meta"><span class="mono">{{ watchdogActive.name }}</span><span>{{ formatBytes(watchdogActive.sizeBytes) }} · {{ formatDateTime(watchdogActive.mtime) }}</span></div>
          <div ref="watchdogLogRef" class="log-box">
            <pre v-if="watchdogLogLines.length" class="log-pre">{{ watchdogLogLines.join('\n') }}</pre>
            <div v-else class="log-empty">暂无日志</div>
          </div>
        </template>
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
const activeQueue = ref('detail')
const logsOpen = ref(false)
const logSource = ref('sidecar')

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

const logPreviewText = computed(() => {
  const lines = logSource.value === 'sidecar' ? sidecarLogLines.value : watchdogLogLines.value
  return lines.length ? lines[lines.length - 1] : '暂无日志'
})

function switchLogSource(src) {
  logSource.value = src === 'watchdog' ? 'watchdog' : 'sidecar'
  if (logsOpen.value) {
    nextTick(() => scrollLogsToBottom())
  }
}

function toggleLogs() {
  logsOpen.value = !logsOpen.value
  if (logsOpen.value) {
    nextTick(() => scrollLogsToBottom())
  }
}

/* ------------------------------ 队列与遥测 ------------------------------ */

const EMPTY_QUEUES = { resign: {}, detail: {}, download: {} }
const queues = computed(() => (sidecarStatus.value && sidecarStatus.value.queues) || EMPTY_QUEUES)
const tasks = computed(() => (sidecarStatus.value && sidecarStatus.value.tasks) || {})
const db = computed(() => (sidecarStatus.value && sidecarStatus.value.db) || {})
const systemInfo = computed(() => (overview.value && overview.value.system) || {})
const services = computed(() => (overview.value && overview.value.services) || {})
const serviceRows = computed(() => (Array.isArray(services.value.items) ? services.value.items : []))
const servicesCheckedAt = computed(() => services.value.checkedAt || null)
const onlineServices = computed(() => serviceRows.value.filter((item) => item && item.listening).length)

const PRIORITY_LABELS = {
  open: { type: 'danger', text: '点开' },
  view: { type: 'primary', text: '预取' },
  backfill: { type: 'warning', text: '回填' },
  bg: { type: 'info', text: '后台' }
}
function priorityTag(p) {
  return PRIORITY_LABELS[p] || { type: 'info', text: p || '—' }
}

/* 重签队列：以 Java 后端 WebResignService 的遥测为准（重签由它执行，sidecar 只在纯 HTTP 失败时兜底）；老后端没有该字段时退回 sidecar /status */
const resignJava = computed(() => (overview.value && overview.value.resign) || null)
const resignFromJava = computed(() => Boolean(resignJava.value))
const resignQ = computed(() => {
  const j = resignJava.value
  if (j) {
    const inflight = Array.isArray(j.inflight) ? j.inflight : []
    return { ...j, pending: Number(j.pending) || inflight.length }
  }
  return queues.value.resign || {}
})
const resignScopeText = computed(() => (resignFromJava.value
  ? '重签由 Java 后端 WebResignService 执行（签名缓存有效期跟随 auth_key）；这里记录每次重签请求，包含缓存命中；8765 sidecar 只在纯 HTTP 失败时兜底。'
  : '重签由 8765 sidecar 执行；这里记录每次 /resign 请求，包含缓存命中。'))
const resignEmptyText = computed(() => (resignFromJava.value
  ? '本次后端启动后暂无重签记录（播放地址失效时会自动重签）'
  : '本次 sidecar 启动后暂无重签记录'))
const resignInflight = computed(() => (Array.isArray(resignQ.value.inflight) ? resignQ.value.inflight : []))
const resignRecent = computed(() => (Array.isArray(resignQ.value.recent) ? resignQ.value.recent : []))
const resignLast = computed(() => resignQ.value.last || null)
const resignDoneText = computed(() => {
  const q = resignQ.value
  if (q.done === undefined || q.done === null) return '—'
  return formatCount(q.done) + ' / ' + formatCount(q.failed ?? 0)
})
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
function intervalText(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n) || n <= 0) return '—'
  if (n >= 60000 && n % 60000 === 0) return Math.round(n / 60000) + ' 分钟'
  return formatDurationSec(n)
}
/* 空闲预热重签：Java WebResignService 定时把热门 / 最新视频的播放地址提前签好，用户点播时直接命中缓存 */
const warmInfo = computed(() => {
  const w = resignQ.value && resignQ.value.warm
  if (!w) return null
  const enabled = w.enabled !== false
  const running = !!w.running
  const rounds = Number(w.rounds) || 0
  const tag = !enabled ? { type: 'info', text: '未启用' } : running ? { type: 'warning', text: '预热中' } : rounds > 0 ? { type: 'success', text: '待命' } : { type: 'info', text: '首轮未开始' }
  const batchMax = Number(w.batchMax) || 0
  const favLimit = Number(w.favLimit) || 0
  const seenLimit = Number(w.seenLimit) || 0
  const l = w.lastRun || null
  let lastText = enabled ? '尚未执行（后端启动约 2 分钟后开始首轮，之后按固定间隔循环）' : '预热已关闭（qtools.resign.warm.enabled=false）'
  if (l) {
    lastText = '最近一轮：候选 ' + (l.selected ?? 0) + ' · 执行 ' + (l.executed ?? 0) + ' · 新签 ' + (l.fresh ?? 0) + ' · 缓存命中 ' + (l.cached ?? 0) + ' · 失败 ' + (l.failed ?? 0) + ' · 耗时 ' + formatDurationSec(l.ms)
    if (l.aborted) lastText += ' · ' + l.aborted
    if (l.error) lastText += ' · ' + l.error
  }
  return {
    enabled, running, rounds, tag,
    intervalText: intervalText(w.intervalMs),
    batchMax, favLimit, seenLimit,
    fresh: Number(w.fresh) || 0,
    cached: Number(w.cached) || 0,
    failed: Number(w.failed) || 0,
    backoff: Number(w.backoff) || 0,
    stateText: !enabled ? '已关闭' : running ? '正在预热…' : '等待下一轮',
    lastAtText: l ? formatDateTime(l.endedAt || l.startedAt) : '—',
    lastTitle: l ? formatDateTime(l.startedAt) + ' ~ ' + formatDateTime(l.endedAt) : '',
    lastText,
    desc: '收藏按收藏时间倒序取最新 ' + favLimit + ' 条，置顶与精选全部，最近播放按最近看过时间倒序取 ' + seenLimit + ' 条，剩余名额全部给最新入库；每轮最多 ' + batchMax + ' 条，缓存仍有效直接命中跳过，失败按帖退避（30 分钟，连续 3 次停 12 小时），与用户触发的重签记录互不干扰。'
  }
})

/* 详情队列 */
const detailQ = computed(() => queues.value.detail || {})
const detailItems = computed(() => (Array.isArray(detailQ.value.items) ? detailQ.value.items : []))
const detailCounts = computed(() => detailQ.value.counts || {})
const detailPriorityText = computed(() => {
  const c = detailCounts.value
  return '点开 ' + (c.open || 0) + ' · 预取 ' + (c.view || 0) + ' · 回填 ' + (c.backfill || 0) + ' · 后台 ' + (c.bg || 0)
})
const backfillInfo = computed(() => {
  const b = detailQ.value.backfill || null
  if (!b || !Number(b.total)) return null
  const total = Number(b.total) || 0
  const done = Number(b.done) || 0
  const remaining = Number(b.remaining) || 0
  const failed = Array.isArray(b.failed) ? b.failed.length : (Number(b.failed) || 0)
  return {
    total,
    done,
    remaining,
    failed,
    queued: Number(detailCounts.value.backfill) || 0,
    finished: remaining === 0 || !!b.finishedAt,
    waiting: (Number(db.value.pendingDetail) || 0) > 0
  }
})
const drain = computed(() => detailQ.value.drain || {})
const detailRecent = computed(() => {
  const jobs = Array.isArray(detailQ.value.recent) ? detailQ.value.recent : []
  const batches = Array.isArray(drain.value.recent) ? drain.value.recent : []
  const rows = jobs.map((r) => ({ ...r, kind: 'queue' }))
  for (const b of batches) {
    rows.push({
      kind: 'drain',
      at: b.at,
      ok: !b.error && Number(b.ok) > 0,
      ms: (Number(b.secs) || 0) * 1000,
      priority: 'drain',
      firstId: b.firstId,
      lastId: b.lastId,
      count: b.count,
      cursor: b.cursor,
      wrapped: !!b.wrapped,
      message: '成功 ' + (b.ok ?? 0) + '/' + (b.total ?? b.count ?? 0) + ' 条' + (b.wrapped ? ' · 新一轮' : '') + (b.error ? ' · ' + b.error : ''),
    })
  }
  rows.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
  return rows.slice(0, 12)
})
const detailStateTag = computed(() => {
  if (!sidecarStatus.value) return { type: 'info', text: 'sidecar 离线' }
  if (detailQ.value.working) return { type: 'primary', text: '抓取中' }
  const p = Number(detailQ.value.pending) || 0
  return p > 0 ? { type: 'warning', text: '排队 ' + p } : { type: 'success', text: '空闲' }
})
const detailIdleHint = computed(() => {
  if (!sidecarStatus.value) return '等待 sidecar 恢复'
  if ((Number(detailQ.value.pending) || 0) > 0) return '即将开始下一个任务'
  const d = drain.value
  if (d.running && d.current) return '队列为空；后台排空正在处理 #' + d.current.firstId + '–#' + d.current.lastId + '（' + d.current.count + ' 条）'
  if (sidecarStatus.value.refreshing) return '队列为空；定时刷新进行中，结束后自动继续排空'
  return '队列为空（后台排空状态见右侧）'
})
const drainStateTag = computed(() => {
  const d = drain.value
  if (!sidecarStatus.value) return { type: 'info', text: '未知' }
  if (!d.enabled) return { type: 'info', text: '已禁用' }
  if (d.running) return { type: 'primary', text: '排空中' }
  if (d.backoff) return { type: 'danger', text: '退避中' }
  if (sidecarStatus.value.refreshing) return { type: 'warning', text: '刷新让路' }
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
.runtime-page { display: flex; flex-direction: column; gap: 16px; }

/* ---------- 页头 ---------- */
.page-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px 20px; }
.page-head__main { min-width: 240px; flex: 1; }
.page-title { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.3; color: var(--el-text-color-primary); }
.page-desc { margin: 6px 0 0; font-size: 13px; line-height: 1.5; color: var(--el-text-color-secondary); }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; }
.toolbar__auto { display: inline-flex; align-items: center; gap: 8px; }
.toolbar-label { font-size: 13px; color: var(--el-text-color-regular); }
.toolbar-hint { font-size: 12px; color: var(--el-text-color-placeholder); }
.refresh-state { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.refresh-loading { color: var(--el-color-primary); }
.page-alert { margin: 0; }
.alert-body { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; width: 100%; }

/* ---------- 顶部总览 ---------- */
.kpi-card { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); background: var(--el-bg-color); border: 1px solid var(--el-border-color-lighter); border-radius: 12px; padding: 14px 4px; }
.kpi-item { display: flex; flex-direction: column; gap: 5px; padding: 0 16px; border-left: 1px solid var(--el-border-color-lighter); min-width: 0; }
.kpi-item:first-child { border-left: none; }
.kpi-label { font-size: 12px; color: var(--el-text-color-secondary); white-space: nowrap; }
.kpi-value { display: flex; align-items: center; gap: 6px; min-height: 26px; font-size: 20px; font-weight: 600; line-height: 1.3; color: var(--el-text-color-primary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.kpi-value--tag { padding: 2px 0; }
.kpi-value em { font-style: normal; font-size: 12px; font-weight: 400; color: var(--el-text-color-secondary); }
.kpi-sub { font-size: 12px; line-height: 1.4; color: var(--el-text-color-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 1400px) {
  .kpi-card { grid-template-columns: repeat(3, minmax(0, 1fr)); row-gap: 14px; }
  .kpi-item:nth-child(4) { border-left: none; }
}
@media (max-width: 768px) {
  .kpi-card { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .kpi-item:nth-child(4) { border-left: 1px solid var(--el-border-color-lighter); }
  .kpi-item:nth-child(odd) { border-left: none; }
}

/* ---------- 卡片与网格 ---------- */
.runtime-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: stretch; }
@media (max-width: 1200px) { .runtime-grid { grid-template-columns: minmax(0, 1fr); } }
.runtime-card { border-radius: 12px; border-color: var(--el-border-color-lighter); display: flex; flex-direction: column; min-width: 0; }
.runtime-card :deep(.el-card__header) { padding: 12px 16px; border-bottom: 1px solid var(--el-border-color-lighter); }
.runtime-card :deep(.el-card__body) { padding: 14px 16px 16px; flex: 1; display: flex; flex-direction: column; min-width: 0; }
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 24px; }
.card-head__right { display: flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; min-width: 0; }
.card-title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 600; color: var(--el-text-color-primary); white-space: nowrap; }
.card-icon { font-size: 16px; color: var(--el-color-primary); }
.card-hint { font-size: 12px; color: var(--el-text-color-secondary); }
.card-role { margin: 0 0 12px; font-size: 12.5px; line-height: 1.6; color: var(--el-text-color-secondary); }
.card-role__label { margin-right: 6px; color: var(--el-text-color-regular); font-weight: 600; }
.card-alert { margin-bottom: 10px; }
.runtime-desc { margin-bottom: 4px; }
.runtime-desc :deep(.el-descriptions__label) { color: var(--el-text-color-secondary); font-weight: 400; }
.runtime-desc :deep(.el-descriptions__content) { word-break: break-word; }
.card-actions { margin-top: auto; padding-top: 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.card-actions :deep(.el-button + .el-button) { margin-left: 0; }
.action-item + .action-item { margin-top: 3px; }
.action-hint { font-size: 12px; line-height: 1.5; color: var(--el-text-color-placeholder); }
.guard-note { margin-left: 8px; font-size: 12px; color: var(--el-text-color-secondary); }

/* ---------- 通用文本 / 状态色 ---------- */
.mono { font-family: Consolas, Monaco, 'Courier New', monospace; font-size: 12px; }
.path-text { font-family: Consolas, Monaco, 'Courier New', monospace; font-size: 12px; white-space: pre-wrap; word-break: break-all; }
.result-ok { color: var(--el-color-success); font-weight: 600; }
.result-running { color: var(--el-color-primary); font-weight: 600; }
.result-muted { color: var(--el-text-color-secondary); }
.result-error { color: var(--el-color-danger); font-weight: 600; }

/* ---------- 队列页签 ---------- */
.queue-card :deep(.el-card__body) { padding-top: 6px; }
.queue-tabs :deep(.el-tabs__header) { margin-bottom: 14px; }
.queue-tabs :deep(.el-tabs__nav-wrap::after) { height: 1px; background: var(--el-border-color-lighter); }
.queue-tabs :deep(.el-tabs__item) { height: 38px; line-height: 38px; font-size: 13px; }
.queue-tab-label { vertical-align: middle; }
.queue-tab-count { display: inline-block; min-width: 18px; margin-left: 6px; padding: 0 6px; border-radius: 9px; font-size: 11px; line-height: 18px; text-align: center; background: var(--el-fill-color); color: var(--el-text-color-regular); vertical-align: middle; }
.scope-tip { margin: -4px 0 12px; font-size: 12px; line-height: 1.5; color: var(--el-text-color-secondary); }
.scope-tip--backfill { color: var(--el-color-warning); }

/* ---------- 统计格 ---------- */
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 12px; }
.stat-grid--6 { grid-template-columns: repeat(6, minmax(0, 1fr)); }
.stat-grid--5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.stat-grid--4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
@media (max-width: 900px) {
  .stat-grid, .stat-grid--6, .stat-grid--5 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
.stat-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; padding: 10px 12px; border-radius: 8px; background: var(--el-fill-color-lighter); }
.stat-label { font-size: 12px; color: var(--el-text-color-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stat-value { font-size: 18px; font-weight: 600; line-height: 1.4; color: var(--el-text-color-primary); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.stat-value em { font-style: normal; font-size: 12px; font-weight: 400; color: var(--el-text-color-secondary); }
.stat-value--sm { font-size: 13px; font-weight: 500; }
.stat-warn { color: var(--el-color-warning); }

/* ---------- 当前任务 / 排空 ---------- */
.queue-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 12px; margin-bottom: 4px; }
@media (max-width: 1100px) { .queue-cols { grid-template-columns: minmax(0, 1fr); } }
.current-box, .drain-box { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 12px 14px; border-radius: 8px; background: var(--el-fill-color-lighter); }
.current-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.queue-sub-title { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.current-elapsed { font-size: 12px; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.current-main { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.current-hint { font-size: 12px; color: var(--el-text-color-secondary); }
.current-idle { font-size: 12.5px; color: var(--el-text-color-secondary); padding: 2px 0; }
.kv-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 768px) { .kv-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.kv { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.kv-label { font-size: 11.5px; color: var(--el-text-color-secondary); }
.kv-value { font-size: 12.5px; color: var(--el-text-color-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.drain-now { font-size: 12.5px; line-height: 1.5; color: var(--el-text-color-regular); }
.drain-last { font-size: 12px; line-height: 1.5; color: var(--el-text-color-secondary); }
.warm-box { margin-bottom: 2px; }
.drain-box .warm-head { margin: 0; align-items: center; }
.warm-title-line { display: inline-flex; align-items: center; gap: 8px; }
.warm-title-line .queue-sub-title { font-size: 13px; font-weight: 600; }
.warm-desc { font-size: 12px; line-height: 1.5; color: var(--el-text-color-secondary); }

/* ---------- 小节标题 ---------- */
.queue-sub-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 14px 0 8px; }
.queue-sub-head > span:first-child { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.queue-sub-hint { font-size: 12px; color: var(--el-text-color-secondary); }

/* ---------- 帖子（封面 + 标题） ---------- */
.post-cell { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 2px 0; }
.post-cover { width: 36px; height: 48px; flex: 0 0 36px; display: block; border-radius: 6px; overflow: hidden; background: var(--el-fill-color-dark); }
.post-cover :deep(img) { width: 100%; height: 100%; display: block; object-fit: cover; }
.post-cover--empty, .post-cover__empty { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; font-size: 10px; color: var(--el-text-color-placeholder); background: var(--el-fill-color-dark); }
.post-cell--current { flex: 1; min-width: 0; }
.post-cell--current .post-cover { width: 44px; height: 58px; flex-basis: 44px; }
.post-cell--batch { gap: 8px; }
.batch-badge { flex: 0 0 36px; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 48px; border-radius: 6px; background: var(--el-fill-color-dark); color: var(--el-text-color-secondary); font-size: 11px; }
.post-main { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
.post-title { font-size: 12.5px; line-height: 1.45; color: var(--el-text-color-primary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.post-sub { font-size: 11.5px; color: var(--el-text-color-secondary); }

/* ---------- 表格 ---------- */
.runtime-page :deep(.el-table) { --el-table-header-bg-color: var(--el-fill-color-lighter); }
.runtime-page :deep(.el-table th.el-table__cell) { font-size: 12px; font-weight: 500; color: var(--el-text-color-secondary); }
.runtime-page :deep(.el-table .cell) { line-height: 1.45; }
.task-cell { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.task-name { font-size: 13px; color: var(--el-text-color-primary); }
.task-desc { font-size: 11.5px; line-height: 1.4; color: var(--el-text-color-secondary); }

/* ---------- 服务器 / 数据 ---------- */
.db-block { margin-top: 4px; }
.db-meta { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 2px; font-size: 12px; color: var(--el-text-color-secondary); }
.db-meta b { margin-left: 6px; font-weight: 500; color: var(--el-text-color-regular); font-variant-numeric: tabular-nums; }
.service-link { color: var(--el-color-primary); text-decoration: none; }
.service-link:hover { text-decoration: underline; }
.service-foot { margin-top: 10px; font-size: 12px; color: var(--el-text-color-secondary); }

/* ---------- 运行日志 ---------- */
.logs-card :deep(.el-card__body) { padding-top: 12px; }
.log-actions { display: flex; align-items: center; gap: 10px; }
.seg { display: inline-flex; padding: 2px; border-radius: 8px; background: var(--el-fill-color); }
.seg-btn { border: none; background: transparent; padding: 4px 10px; border-radius: 6px; font-size: 12px; line-height: 1.4; color: var(--el-text-color-secondary); cursor: pointer; }
.seg-btn.active { background: var(--el-bg-color); color: var(--el-text-color-primary); font-weight: 600; }
.log-preview { font-size: 12px; line-height: 1.5; color: var(--el-text-color-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 2px 0; }
.log-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.log-title { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.log-sub { font-size: 12px; color: var(--el-text-color-placeholder); }
.log-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.log-tab { padding: 4px 10px; border: 1px solid var(--el-border-color); border-radius: 6px; background: var(--el-fill-color-blank); color: var(--el-text-color-regular); font-family: Consolas, Monaco, 'Courier New', monospace; font-size: 12px; line-height: 1.5; cursor: pointer; transition: color 0.15s, border-color 0.15s, background-color 0.15s; }
.log-tab:hover { color: var(--el-color-primary); border-color: var(--el-color-primary-light-5); }
.log-tab.active { color: var(--el-color-primary); border-color: var(--el-color-primary); background: var(--el-color-primary-light-9); font-weight: 600; }
.log-meta { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin-bottom: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
.log-box { height: 260px; overflow: auto; padding: 10px 12px; border: 1px solid var(--el-border-color-lighter); border-radius: 8px; background: var(--el-fill-color-light); }
.log-pre { margin: 0; font-family: Consolas, Monaco, 'Courier New', monospace; font-size: 12px; line-height: 1.55; color: var(--el-text-color-regular); white-space: pre-wrap; word-break: break-all; }
.log-empty { font-size: 12px; color: var(--el-text-color-placeholder); }
</style>
