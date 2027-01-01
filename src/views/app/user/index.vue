<template>
  <div class="app-container app-user-page" data-testid="app-user-page">
    <div class="page-head">
      <div class="head-left">
        <h2 class="page-title">用户管理</h2>
        <p class="page-sub">用户端账号（独立于后台 sys_user）：资料 / 密码 / 封禁 / 删除</p>
      </div>
      <div class="head-right">
        <el-button :loading="loading" :size="isNarrow ? 'small' : 'default'" @click="loadAll" data-testid="refresh-btn">
          刷新
        </el-button>
      </div>
    </div>

    <!-- 统计卡片：点卡片 = 按该状态筛选（再点一次回到全部） -->
    <div class="stats-row" data-testid="stats-row">
      <div
        v-for="card in statCards"
        :key="card.key"
        class="stat-card"
        :class="[card.tone, { active: query.status === card.key }]"
        :data-testid="'stat-' + (card.key || 'total')"
        @click="filterByCard(card.key)"
      >
        <span class="stat-value" :data-testid="'stat-value-' + (card.key || 'total')">{{ stats[card.field] }}</span>
        <span class="stat-label">{{ card.label }}</span>
      </div>
    </div>

    <!-- 筛选 + 搜索 + 批量操作 -->
    <el-form :inline="true" class="filter-bar" @submit.prevent>
      <el-form-item label="状态">
        <el-select
          v-model="query.status"
          placeholder="全部"
          class="status-select"
          data-testid="status-filter"
          @change="handleQuery"
        >
          <el-option label="全部" value="" />
          <el-option :label="'待审核（' + stats.pending + '）'" value="pending" />
          <el-option :label="'正常（' + stats.approved + '）'" value="approved" />
          <el-option :label="'已拒绝（' + stats.rejected + '）'" value="rejected" />
          <el-option :label="'已封禁（' + stats.banned + '）'" value="banned" />
        </el-select>
      </el-form-item>
      <el-form-item label="搜索">
        <el-input
          v-model="query.keyword"
          placeholder="用户名 / 昵称"
          clearable
          class="kw-input"
          data-testid="kw-input"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="handleQuery" data-testid="search-btn">搜索</el-button>
        <el-button @click="handleReset" data-testid="reset-btn">重置</el-button>
      </el-form-item>
      <el-form-item class="batch-bar">
        <el-button
          type="success"
          plain
          size="small"
          :disabled="selection.length === 0"
          :loading="batchLoading"
          data-testid="batch-approve"
          @click="handleBatchApprove"
        >
          批量通过{{ selection.length ? '（' + selection.length + '）' : '' }}
        </el-button>
        <el-button
          type="warning"
          plain
          size="small"
          :disabled="selection.length === 0"
          :loading="batchLoading"
          data-testid="batch-ban"
          @click="handleBatchBan"
        >
          批量封禁
        </el-button>
        <el-button
          plain
          size="small"
          :disabled="selection.length === 0"
          :loading="batchLoading"
          data-testid="batch-unban"
          @click="handleBatchUnban"
        >
          批量解封
        </el-button>
      </el-form-item>
    </el-form>

    <el-table
      v-loading="loading"
      :data="rows"
      class="user-table"
      row-key="id"
      :empty-text="emptyText"
      @selection-change="(v) => (selection = v)"
    
          :tooltip-options="{ appendTo: 'body' }">
      <el-table-column type="selection" width="36" />
      <el-table-column label="ID" width="44">
        <template #default="{ row }">
          <span class="mono" :data-testid="'user-id-' + row.username">{{ row.id }}</span>
        </template>
      </el-table-column>
      <el-table-column label="用户" min-width="150">
        <template #default="{ row }">
          <div class="user-cell">
            <el-avatar :size="28" :src="avatarSrc(row.avatar)" class="user-avatar">
              {{ (row.nickname || row.username || '?').slice(0, 1).toUpperCase() }}
            </el-avatar>
            <div class="user-meta">
              <span class="user-nickname" :data-testid="'nickname-' + row.username">{{ row.nickname || '—' }}</span>
              <span class="user-account" :data-testid="'user-name-' + row.username">@{{ row.username }}</span>
            </div>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="68">
        <template #default="{ row }">
          <el-tag :type="tagType(row)" effect="light" :data-testid="'status-' + row.username">
            {{ row.badgeText || row.statusText || row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <!-- P5.89：角色列（两档）—— 行内切换走 PUT /api/app/admin/users/{id} {role}（需 app:user:edit） -->
      <el-table-column label="角色" width="112">
        <template #default="{ row }">
          <el-select
            :model-value="row.role || 'user'"
            size="small"
            class="role-select"
            :data-testid="'role-' + row.username"
            :data-role-value="row.role || 'user'"
            @change="(v) => handleRoleChange(row, v)"
          >
            <el-option label="普通用户" value="user" />
            <el-option label="站长" value="owner" />
          </el-select>
        </template>
      </el-table-column>
      <!-- P6.26：可见内容上限（owner 不受限） -->
      <el-table-column label="可见内容" width="112">
        <template #default="{ row }">
          <!-- P6.28：owner 不受上限限制，显示「不受限」而不是一个锁死的档位（会被误会成只给到指导级） -->
          <el-tag v-if="(row.role || 'user') === 'owner'" size="small" type="info" :data-testid="'maxrating-' + row.username">不受限</el-tag>
          <el-select
            v-else
            :model-value="row.maxRating || 'guidance'"
            size="small"
            class="role-select"
            :data-testid="'maxrating-' + row.username"
            @change="(v) => handleMaxRatingChange(row, v)"
          >
            <el-option label="大众级" value="general" />
            <el-option label="家长指导" value="guidance" />
            <el-option label="限制级" value="restricted" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="工具权限" min-width="170">
        <template #default="{ row }">
          <el-tooltip :content="toolAccessTooltip(row)" placement="top" :disabled="!row.toolAccess">
            <div class="tool-access-cell" :data-testid="'tool-access-' + row.username">
              <template v-if="row.toolAccess">
                <template v-if="isOwnerRow(row)">
                  <el-tag size="small" type="warning" effect="light">全部 {{ row.toolAccess.totalCount || 0 }} 个</el-tag>
                </template>
                <template v-else>
                  <el-tag size="small" type="info" effect="plain">公开 {{ row.toolAccess.publicCount || 0 }}</el-tag>
                  <el-tag v-if="row.toolAccess.loginCount > 0" size="small" type="info" effect="plain">
                    登录 {{ row.toolAccess.loginCount }}
                  </el-tag>
                  <el-tag
                    v-for="g in row.toolAccess.specific || []"
                    :key="g.toolId"
                    size="small"
                    :type="g.expired ? 'info' : 'primary'"
                    :effect="g.expired ? 'plain' : 'light'"
                    :class="{ 'is-expired': g.expired }"
                  >{{ g.toolName }}<template v-if="g.expired">（已过期）</template></el-tag>
                </template>
              </template>
              <span v-else class="num">—</span>
            </div>
          </el-tooltip>
        </template>
      </el-table-column>
      <el-table-column label="封禁原因" min-width="84" show-overflow-tooltip>
        <template #default="{ row }">
          <span class="ban-reason" :data-testid="'banreason-' + row.username">{{ row.bannedReason || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="注册时间" width="84">
        <template #default="{ row }">
          <span class="mono dt" :data-testid="'created-' + row.username">{{ row.createdAt || '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column label="最后登录" width="84">
        <template #default="{ row }">
          <span class="mono dt" :data-testid="'lastlogin-' + row.username">{{ row.lastLoginAt || '—' }}</span>
        </template>
      </el-table-column>
      <!-- 操作列：状态驱动主操作（待审核=通过+拒绝；已拒绝=通过；已封禁=解封；正常只留详情+更多）；
           编辑资料/重置密码/工具权限已并入「详情」弹窗；封禁/撤销为待审核/删除收进「更多」；站长行只留详情 -->
      <el-table-column label="操作" width="220" :fixed="isNarrow ? false : 'right'" class-name="ops-column">
        <template #default="{ row }">
          <div class="ops-row" :data-testid="'ops-' + row.username">
            <el-button class="op-btn" size="small" :data-testid="'detail-' + row.username" @click="openDetail(row)">
              详情
            </el-button>
            <template v-if="!isOwnerRow(row)">
              <el-button
                v-if="!row.banned && (row.status === 'pending' || row.status === 'rejected')"
                class="op-btn"
                size="small"
                type="success"
                plain
                :data-testid="'approve-' + row.username"
                @click="handleApprove(row)"
              >
                通过
              </el-button>
              <el-button
                v-if="!row.banned && row.status === 'pending'"
                class="op-btn"
                size="small"
                type="warning"
                plain
                :data-testid="'reject-' + row.username"
                @click="openReject(row)"
              >
                拒绝
              </el-button>
              <el-button
                v-if="row.banned"
                class="op-btn"
                size="small"
                type="success"
                plain
                :data-testid="'unban-' + row.username"
                @click="handleUnban(row)"
              >
                解封
              </el-button>
              <el-dropdown
                trigger="click"
                placement="bottom-end"
                popper-class="app-user-more-menu"
                class="op-more"
                @command="(cmd) => handleRowCommand(cmd, row)"
              >
                <el-button class="op-btn op-more-btn" size="small" :data-testid="'more-' + row.username">
                  更多<el-icon class="op-caret"><arrow-down /></el-icon>
                </el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-if="!row.banned"
                      command="ban"
                      class="menu-danger"
                      :data-testid="'ban-' + row.username"
                    >封禁</el-dropdown-item>
                    <el-dropdown-item
                      v-if="row.status !== 'pending'"
                      command="pending"
                      :data-testid="'pending-' + row.username"
                    >撤销为待审核</el-dropdown-item>
                    <el-dropdown-item command="delete" divided class="menu-danger" :data-testid="'delete-' + row.username">删除</el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </template>
          </div>
        </template>
      </el-table-column>
    </el-table>

    <el-pagination
      class="pager"
      v-model:current-page="query.page"
      v-model:page-size="query.size"
      :total="total"
      :page-sizes="[10, 20, 50]"
      :layout="isNarrow ? 'total, prev, pager, next' : 'total, sizes, prev, pager, next, jumper'"
      background
      data-testid="pager"
      @size-change="handleQuery"
      @current-change="loadList"
    />

    <!-- 拒绝原因 -->
    <el-dialog v-model="rejectVisible" title="拒绝注册" :width="dialogWidth" append-to-body destroy-on-close>
      <div data-testid="reject-dialog">
        <p class="dlg-tip">
          正在拒绝账号 <b>{{ rejectRow && rejectRow.username }}</b>。原因会写进审核备注，用户登录时能看到。
        </p>
        <el-input
          v-model="rejectNote"
          type="textarea"
          :rows="3"
          maxlength="200"
          show-word-limit
          placeholder="拒绝原因（必填），例如：邀请码来源无法核对"
          data-testid="reject-note"
        />
        <p v-if="rejectError" class="dlg-error" data-testid="reject-error">{{ rejectError }}</p>
      </div>
      <template #footer>
        <el-button @click="rejectVisible = false">取消</el-button>
        <el-button type="danger" :loading="rejectSaving" data-testid="reject-confirm" @click="submitReject">
          确认拒绝
        </el-button>
      </template>
    </el-dialog>

    <!-- 封禁 -->
    <el-dialog v-model="banVisible" title="封禁账号" :width="dialogWidth" append-to-body destroy-on-close>
      <div data-testid="ban-dialog">
        <p class="dlg-tip">
          正在封禁 <b>{{ banRow && banRow.username }}</b>。封禁与审核状态互相独立：解封后会回到封禁前的审核状态。
        </p>
        <el-input
          v-model="banReason"
          type="textarea"
          :rows="3"
          maxlength="200"
          show-word-limit
          placeholder="封禁原因（可选），例如：发布违规内容"
          data-testid="ban-reason"
        />
        <p v-if="banError" class="dlg-error" data-testid="ban-error">{{ banError }}</p>
      </div>
      <template #footer>
        <el-button @click="banVisible = false">取消</el-button>
        <el-button type="warning" :loading="banSaving" data-testid="ban-confirm" @click="submitBan">确认封禁</el-button>
      </template>
    </el-dialog>

    <!-- 详情：弹窗（2027-01-01 优化：详情与管理合一，四个页签：概览 / 资料 / 安全 / 工具权限） -->
    <el-dialog
      v-model="detailVisible"
      title="账号详情"
      :width="detailWidth"
      class="detail-dialog"
      append-to-body
      destroy-on-close
      data-testid="detail-dialog"
      @closed="onDetailClosed"
    >
      <div v-if="detail" data-testid="detail-panel" class="detail-panel">
        <div class="detail-hero" data-testid="detail-hero">
          <el-avatar :size="40" :src="detail.avatar || undefined" class="detail-avatar">
            {{ (detail.nickname || detail.username || '?').slice(0, 1) }}
          </el-avatar>
          <div class="detail-hero-main">
            <div class="detail-hero-name">
              {{ detail.nickname || detail.username }}
              <span class="detail-hero-account">@{{ detail.username }}</span>
            </div>
            <div class="detail-hero-tags">
              <el-tag :type="tagType(detail)" effect="light" size="small">{{ detail.badgeText || detail.statusText || detail.status }}</el-tag>
              <el-tag :type="roleTagType(detail.role)" effect="light" size="small">{{ detail.roleText || roleText(detail.role) }}</el-tag>
              <el-tag v-if="detail.banned" type="danger" effect="plain" size="small">已封禁</el-tag>
            </div>
          </div>
        </div>
        <el-tabs v-model="detailTab" class="detail-tabs" data-testid="detail-tabs" @tab-change="handleDetailTabChange">
          <el-tab-pane label="概览" name="overview">
        <section class="detail-section" data-testid="detail-section-basic">
          <h4 class="section-title">基本信息</h4>
          <el-descriptions :column="detailColumns" border size="small">
            <el-descriptions-item label="ID">{{ detail.id }}</el-descriptions-item>
            <el-descriptions-item label="用户名">{{ detail.username }}</el-descriptions-item>
            <el-descriptions-item label="昵称">{{ detail.nickname || '—' }}</el-descriptions-item>
            <el-descriptions-item label="邀请码">{{ detail.inviteCode || '—' }}</el-descriptions-item>
            <el-descriptions-item label="注册时间">{{ detail.createdAt || '—' }}</el-descriptions-item>
            <el-descriptions-item label="最后登录">{{ detail.lastLoginAt || '—' }}</el-descriptions-item>
            <el-descriptions-item label="最近修改">{{ detail.updateTime || '—' }}</el-descriptions-item>
            <el-descriptions-item label="注册 IP">{{ detail.registerIp || '—' }}</el-descriptions-item>
          </el-descriptions>
          <div v-if="detailIdentities.length" class="identity-block">
            <span class="identity-label">登录身份</span>
            <span v-for="it in detailIdentities" :key="it.type + it.identifier" class="identity-line">
              {{ identityTypeText(it.type) }}：{{ it.identifier }}
            </span>
          </div>
        </section>

        <section class="detail-section" data-testid="detail-section-status">
          <h4 class="section-title">状态与审核</h4>
          <el-descriptions :column="detailColumns" border size="small">
            <el-descriptions-item label="状态">
              <el-tag :type="tagType(detail)" effect="light">{{ detail.badgeText || detail.statusText }}</el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="角色">
              <el-tag :type="roleTagType(detail.role)" effect="light" data-testid="detail-role">
                {{ detail.roleText || roleText(detail.role) }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="封禁">{{ detail.banned ? '已封禁' : '未封禁' }}</el-descriptions-item>
            <el-descriptions-item label="封禁原因">{{ detail.bannedReason || '—' }}</el-descriptions-item>
            <el-descriptions-item label="封禁时间">{{ detail.bannedAt || '—' }}</el-descriptions-item>
            <el-descriptions-item label="审核备注">{{ detail.reviewNote || '—' }}</el-descriptions-item>
            <el-descriptions-item label="管理员备注">{{ detail.adminNote || '—' }}</el-descriptions-item>
            <el-descriptions-item label="审核时间">{{ detail.reviewedAt || '—' }}</el-descriptions-item>
            <el-descriptions-item label="审核人" :span="detailColumns">
              <div v-if="detail.reviewer" class="reviewer-cell" data-testid="detail-reviewer">
                <el-avatar :size="26" :src="avatarSrc(detail.reviewer.avatar)" class="reviewer-avatar">
                  {{ (detail.reviewer.nickName || detail.reviewer.userName || '?').slice(0, 1).toUpperCase() }}
                </el-avatar>
                <div class="reviewer-meta">
                  <div class="reviewer-name">
                    {{ detail.reviewer.nickName || detail.reviewer.userName || ('管理员 #' + detail.reviewer.id) }}
                    <span v-if="detail.reviewer.userName" class="reviewer-account">@{{ detail.reviewer.userName }}</span>
                  </div>
                  <div class="reviewer-tags">
                    <el-tag
                      v-for="roleName in detail.reviewer.roleNames || []"
                      :key="roleName"
                      size="small"
                      type="warning"
                      effect="light"
                    >{{ roleName }}</el-tag>
                    <span v-if="detail.reviewer.deptName" class="reviewer-dept">{{ detail.reviewer.deptName }}</span>
                    <span class="reviewer-id">ID {{ detail.reviewer.id }}</span>
                  </div>
                </div>
              </div>
              <span v-else data-testid="detail-reviewer-empty">
                {{ detail.reviewedBy ? '管理员 #' + detail.reviewedBy + '（账号不存在）' : '—' }}
              </span>
            </el-descriptions-item>
          </el-descriptions>
        </section>

        <section class="detail-section" data-testid="detail-section-stats">
          <h4 class="section-title">数据统计</h4>
          <el-descriptions :column="detailColumns" border size="small">
            <el-descriptions-item label="内容收藏">
              <span class="stat-cell">
                <span :data-testid="'detail-content-favorite-' + detail.username">{{ showCount(detail.contentFavoriteCount) }}</span>
                <el-tooltip :content="countHints.contentFavorite" placement="top">
                  <el-icon class="stat-hint" data-testid="hint-content-favorite"><question-filled /></el-icon>
                </el-tooltip>
              </span>
            </el-descriptions-item>
            <el-descriptions-item label="看过内容">
              <span class="stat-cell">
                <span :data-testid="'detail-content-seen-' + detail.username">{{ showCount(detail.contentSeenCount) }}</span>
                <el-tooltip :content="countHints.contentSeen" placement="top">
                  <el-icon class="stat-hint" data-testid="hint-content-seen"><question-filled /></el-icon>
                </el-tooltip>
              </span>
            </el-descriptions-item>
            <el-descriptions-item label="工具访问">
              <span class="stat-cell">
                <span :data-testid="'detail-tool-visit-' + detail.username">{{ showCount(detail.toolVisitCount) }}</span>
                <el-tooltip :content="countHints.toolVisit" placement="top">
                  <el-icon class="stat-hint" data-testid="hint-tool-visit"><question-filled /></el-icon>
                </el-tooltip>
              </span>
            </el-descriptions-item>
            <el-descriptions-item label="工具收藏">
              <span class="stat-cell">
                <span :data-testid="'detail-tool-favorite-' + detail.username">{{ showCount(detail.toolFavoriteCount) }}</span>
                <el-tooltip :content="countHints.toolFavorite" placement="top">
                  <el-icon class="stat-hint" data-testid="hint-tool-favorite"><question-filled /></el-icon>
                </el-tooltip>
              </span>
            </el-descriptions-item>
          </el-descriptions>
        </section>
          </el-tab-pane>

          <el-tab-pane label="资料" name="profile">
            <div data-testid="detail-profile-pane" class="detail-pane">
              <el-form label-position="top" @submit.prevent>
                <el-form-item label="头像">
                  <div class="avatar-uploader-row">
                    <el-upload
                      class="avatar-uploader"
                      :action="uploadAction"
                      :headers="uploadHeaders"
                      :show-file-list="false"
                      :disabled="avatarUploading"
                      accept="image/jpeg,image/png,image/webp"
                      :before-upload="beforeAvatarUpload"
                      :on-success="handleAvatarSuccess"
                      :on-error="handleAvatarError"
                      data-testid="edit-avatar-upload"
                    >
                      <div class="avatar-upload-trigger" data-testid="avatar-upload-trigger">
                        <el-avatar :size="48" :src="editAvatarSrc" class="edit-avatar-preview">
                          {{ (editForm.nickname || detail.username || '?').slice(0, 1).toUpperCase() }}
                        </el-avatar>
                        <span class="avatar-upload-action">{{ avatarUploading ? '上传中…' : '更换头像' }}</span>
                      </div>
                    </el-upload>
                    <el-button
                      v-if="editForm.avatar"
                      text
                      type="danger"
                      size="small"
                      data-testid="avatar-remove"
                      @click="removeAvatar"
                    >移除头像</el-button>
                  </div>
                  <div class="avatar-upload-hint">支持 JPG / PNG / WebP，大小不超过 2MB；保存资料后生效。</div>
                </el-form-item>
                <el-form-item label="昵称">
                  <el-input v-model="editForm.nickname" maxlength="64" placeholder="展示用昵称" data-testid="edit-nickname" />
                </el-form-item>
                <el-form-item label="管理员备注">
                  <el-input
                    v-model="editForm.adminNote"
                    type="textarea"
                    :rows="2"
                    maxlength="255"
                    show-word-limit
                    placeholder="仅后台可见，不参与登录拦截（留空 = 清空）"
                    data-testid="edit-note"
                  />
                </el-form-item>
              </el-form>
              <p v-if="editError" class="dlg-error" data-testid="edit-error">{{ editError }}</p>
              <div class="pane-actions">
                <el-button type="primary" :loading="editSaving" data-testid="edit-save" @click="submitEdit">保存资料</el-button>
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane label="安全" name="security">
            <div data-testid="detail-security-pane" class="detail-pane">
              <p class="dlg-tip">
                正在重置 <b>{{ detail.username }}</b> 的密码。重置后旧密码立即失效，该账号所有已登录会话一并下线。
              </p>
              <el-form label-position="top" @submit.prevent>
                <el-form-item label="新密码">
                  <div class="pwd-row">
                    <el-input
                      v-model="pwdInput"
                      :type="pwdVisible ? 'text' : 'password'"
                      maxlength="64"
                      placeholder="8~64 位，须含字母和数字"
                      data-testid="pwd-input"
                      @keyup.enter="submitResetPwd"
                    />
                    <el-button
                      class="pwd-eye-btn"
                      :aria-label="pwdVisible ? '隐藏新密码' : '显示新密码'"
                      data-testid="pwd-toggle"
                      @click="pwdVisible = !pwdVisible"
                    >
                      <el-icon><component :is="pwdVisible ? Hide : View" /></el-icon>
                      {{ pwdVisible ? '隐藏' : '显示' }}
                    </el-button>
                    <el-button class="pwd-generate-btn" data-testid="pwd-generate" @click="fillGeneratedPassword">
                      随机生成密码
                    </el-button>
                  </div>
                </el-form-item>
                <el-form-item label="确认新密码">
                  <div class="pwd-row">
                    <el-input
                      v-model="pwdConfirm"
                      :type="pwdConfirmVisible ? 'text' : 'password'"
                      maxlength="64"
                      placeholder="再次输入新密码"
                      data-testid="pwd-confirm"
                      @keyup.enter="submitResetPwd"
                    />
                    <el-button
                      class="pwd-eye-btn"
                      :aria-label="pwdConfirmVisible ? '隐藏确认密码' : '显示确认密码'"
                      data-testid="pwd-confirm-toggle"
                      @click="pwdConfirmVisible = !pwdConfirmVisible"
                    >
                      <el-icon><component :is="pwdConfirmVisible ? Hide : View" /></el-icon>
                      {{ pwdConfirmVisible ? '隐藏' : '显示' }}
                    </el-button>
                  </div>
                </el-form-item>
              </el-form>
              <div class="pane-actions">
                <el-button type="primary" :loading="pwdSaving" data-testid="pwd-submit" @click="submitResetPwd">
                  {{ pwdResult ? '再次重置' : '确认重置' }}
                </el-button>
              </div>
              <div v-if="pwdResult" class="pwd-result" data-testid="pwd-result">
                <p class="pwd-result-title">新密码（只显示这一次，请立即复制）：</p>
                <div class="pwd-result-row">
                  <code :data-testid="'pwd-value-' + detail.username">{{ pwdResult }}</code>
                  <el-button size="small" type="primary" plain data-testid="pwd-copy" @click="copyPassword">复制</el-button>
                </div>
                <p class="pwd-hint">会话已撤销 {{ pwdRevoked }} 个；关闭弹窗后无法再次查看该密码。</p>
              </div>
              <p v-if="pwdError" class="dlg-error" data-testid="pwd-error">{{ pwdError }}</p>
            </div>
          </el-tab-pane>

          <el-tab-pane label="工具权限" name="grant">
            <div data-testid="detail-grant-pane" class="detail-pane">
              <div v-if="detailIsOwner" class="grant-owner-tip" data-testid="grant-owner-tip">
                站长默认全部工具可用，无需配置专属工具权限。
              </div>
              <div v-else v-loading="toolGrantLoading" class="grant-pane-body" data-testid="tool-grant-dialog">
                <p class="dlg-tip">
                  只列出「可见范围 = 指定用户」的工具；勾选 = 加入白名单，保存时全量覆盖这个账号的专属工具权限（公开 / 登录可见的工具不受影响，站长永远全可见）。
                </p>
                <div v-if="!toolGrantLoading && toolGrantTools.length === 0" class="grant-empty">
                  暂无「指定用户」可见的工具，请先到「工具管理」里把某个工具的可见范围设为「指定用户」。
                </div>
                <template v-else>
                  <div class="grant-tool-list">
                    <el-checkbox
                      v-for="t in toolGrantTools"
                      :key="t.id"
                      :model-value="toolGrantToolIds.includes(t.id)"
                      @change="(v) => toggleToolGrantTool(t.id, v)"
                    >
                      <span class="grant-tool-name">{{ t.toolName }}</span>
                      <span class="grant-tool-route">{{ t.toolRoute }}</span>
                      <el-tag v-if="t.expiredForUser" type="info" size="small" effect="plain">已过期</el-tag>
                    </el-checkbox>
                  </div>
                  <div class="grant-expire-row">
                    <span class="grant-expire-label">到期时间</span>
                    <el-date-picker
                      v-model="toolGrantExpireAt"
                      type="datetime"
                      value-format="YYYY-MM-DD HH:mm:ss"
                      placeholder="不填 = 永久有效"
                      clearable
                      style="width: 200px"
                    />
                  </div>
                  <div class="pane-actions">
                    <el-button
                      type="primary"
                      :loading="toolGrantSaving"
                      :disabled="toolGrantLoading || toolGrantTools.length === 0"
                      data-testid="tool-grant-save"
                      @click="submitToolGrant"
                    >保存工具权限</el-button>
                  </div>
                </template>
              </div>
            </div>
          </el-tab-pane>
        </el-tabs>
      </div>
      <template #footer>
        <el-button data-testid="detail-close" @click="detailVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup name="AppUserManage">
/**
 * 用户管理（P5.81，管理端；P5.79 的「用户审核」升级版）
 *
 * 后端契约（AppUserAdminController，全部真实 HTTP 状态码 + {"error":"..."}）：
 *   GET    /api/app/admin/users?status=&keyword=&page=&size=  → { code, rows, total }
 *   GET    /api/app/admin/users/stats                        → { total, pending, approved, rejected, banned, newToday, activeRecently }
 *   GET    /api/app/admin/users/{id}                         → 单行详情（+ identities / counts）
 *   PUT    /api/app/admin/users/{id} { nickname?, avatar?, adminNote? } → 改资料（只改传入字段）
 *          adminNote = 管理员内部备注（admin_note 列），与拒绝原因 reviewNote 分开；reviewNote 只由审核/拒绝写入
 *   POST   /api/app/admin/users/{id}/reset-password { password? }        → 重置密码（空=生成随机）
 *   POST   /api/app/admin/users/{id}/ban { reason? }         → 封禁
 *   POST   /api/app/admin/users/{id}/unban                   → 解封
 *   DELETE /api/app/admin/users/{id}?confirm=1               → 真删除（返回被删用户名）
 *   POST   /api/app/admin/users/{id}/approve|reject、PUT /{id}/status、POST /batch/approve|ban|unban
 *
 * 分页与筛选都在服务端做（status / keyword 透传）；每次写操作后重新拉当前页 + 统计，
 * 保证「切完状态刷新保持」不是靠前端本地改行。
 */
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, Hide, QuestionFilled, View } from '@element-plus/icons-vue'
import { getToken } from '@/utils/auth'
import {
  listAppUsers,
  getAppUserStats,
  getAppUser,
  updateAppUser,
  updateAppUserRole,
  resetAppUserPassword,
  banAppUser,
  unbanAppUser,
  deleteAppUser,
  approveAppUser,
  rejectAppUser,
  setAppUserStatus,
  batchApproveAppUsers,
  batchBanAppUsers,
  batchUnbanAppUsers,
  updateAppUserMaxRating
} from '@/api/appUser'
// 2027-01-01 工具可见权限：按用户看/改「指定用户可见」工具的专属授权
import { listInfo } from '@/api/qtool/info'
import { listUserGrants, saveUserGrants } from '@/api/qtool/grant'

const { proxy } = getCurrentInstance()

const rows = ref([])
const total = ref(0)
const loading = ref(false)
const batchLoading = ref(false)
const selection = ref([])
const pageError = ref('')
const stats = reactive({ total: 0, pending: 0, approved: 0, rejected: 0, banned: 0, newToday: 0, activeRecently: 0 })
const query = reactive({ status: '', keyword: '', page: 1, size: 10 })

const statCards = [
  { key: '', label: '总数', field: 'total', tone: 'tone-total' },
  { key: 'pending', label: '待审核', field: 'pending', tone: 'tone-pending' },
  { key: 'approved', label: '正常', field: 'approved', tone: 'tone-approved' },
  { key: 'rejected', label: '已拒绝', field: 'rejected', tone: 'tone-rejected' },
  { key: 'banned', label: '已封禁', field: 'banned', tone: 'tone-banned' }
]

const rejectVisible = ref(false)
const rejectRow = ref(null)
const rejectNote = ref('')
const rejectError = ref('')
const rejectSaving = ref(false)

// 资料 / 重置密码 / 工具权限均已并入「账号详情」弹窗的页签，不再单独开弹窗
const editForm = reactive({ nickname: '', avatar: '', adminNote: '' })
const editError = ref('')
const editSaving = ref(false)
const avatarUploading = ref(false)
const uploadAction = (import.meta.env.VITE_APP_BASE_API || '') + '/common/upload'
const uploadHeaders = { Authorization: 'Bearer ' + (getToken() || '') }
const editAvatarSrc = computed(() => avatarSrc(editForm.avatar))

const pwdInput = ref('')
const pwdConfirm = ref('')
const pwdVisible = ref(false)
const pwdConfirmVisible = ref(false)
const pwdResult = ref('')
const pwdRevoked = ref(0)
const pwdError = ref('')
const pwdSaving = ref(false)

const banVisible = ref(false)
const banRow = ref(null)
const banReason = ref('')
const banError = ref('')
const banSaving = ref(false)

const detailVisible = ref(false)
const detail = ref(null)
const detailTab = ref('overview')
const detailIsOwner = computed(() => !!(detail.value && detail.value.role === 'owner'))
/** 登录身份：后端已过滤 username，前端再兜一层，避免旧接口/缓存把用户名当身份重复展示 */
const detailIdentities = computed(() => {
  const list = detail.value && Array.isArray(detail.value.identities) ? detail.value.identities : []
  return list.filter((it) => it && String(it.type || '').toLowerCase() !== 'username')
})

/* 2027-01-01 工具可见权限（按用户维度）：只操作 visibility=2 的工具白名单；作为详情弹窗第四个页签懒加载 */
const toolGrantTools = ref([])
const toolGrantToolIds = ref([])
const toolGrantExpireAt = ref(null)
const toolGrantLoading = ref(false)
const toolGrantSaving = ref(false)
const toolGrantLoadedId = ref(null)
let grantLoadSeq = 0

/* 窄屏（375）适配：弹窗/抽屉宽度与分页布局跟着视口走 */
const viewportWidth = ref(typeof window === 'undefined' ? 1440 : window.innerWidth)
const isNarrow = computed(() => viewportWidth.value < 768)
const dialogWidth = computed(() => (isNarrow.value ? '92%' : '480px'))
/* 详情弹窗：宽 min(760px, 94vw)，窄屏自动全宽；内部四个页签（概览/资料/安全/工具权限） */
const detailWidth = 'min(760px, 94vw)'
const detailColumns = computed(() => (isNarrow.value ? 1 : 2))
function onResize() {
  viewportWidth.value = window.innerWidth
}

const emptyText = computed(() => (pageError.value ? pageError.value : '没有符合条件的账号'))

/* 数据统计说明：2027-01-01 起用 QTools 当前真实可查的四项，旧 QMedia 三项已删除 */
const countHints = {
  contentFavorite: '内容收藏：内容社区里收藏的帖子数（tool_web_user_item kind=fav）',
  contentSeen: '看过内容：内容社区里点开详情看过的帖子数（kind=seen；已浏览进度不混用）',
  toolVisit: '工具访问：访问工具页的累计次数（tool_visit，按登录账号 u:<id> 归属）',
  toolFavorite: '工具收藏：收藏的工具数（tool_favorite）'
}

/** 相对路径（/profile/upload/...）补上管理端 API 前缀；外链和 data/blob 原样显示 */
function avatarSrc(value) {
  if (!value) return undefined
  const v = String(value)
  if (/^(https?:)?\/\//i.test(v) || v.startsWith('data:') || v.startsWith('blob:')) return v
  const base = import.meta.env.VITE_APP_BASE_API || ''
  return base + (v.startsWith('/') ? v : '/' + v)
}

function identityTypeText(type) {
  const map = { email: '邮箱', phone: '手机号', wechat: '微信', qq: 'QQ', github: 'GitHub' }
  return map[String(type || '').toLowerCase()] || type || '未知'
}

/** 工具权限列 hover 明细：站长给总量拆分，普通用户给公开/登录可见 + 专属工具与到期时间 */
function toolAccessTooltip(row) {
  const access = row && row.toolAccess
  if (!access) return ''
  if (isOwnerRow(row)) {
    return '站长默认全部工具可用：共 ' + (access.totalCount || 0) + ' 个（公开 ' + (access.publicCount || 0) +
      ' / 登录可见 ' + (access.loginCount || 0) + ' / 指定用户 ' + (access.grantCount || 0) + '）'
  }
  const parts = [
    '公开 ' + (access.publicCount || 0) + ' 个',
    '登录可见 ' + (access.loginCount || 0) + ' 个'
  ]
  const specific = Array.isArray(access.specific) ? access.specific : []
  if (!specific.length) {
    parts.push('无专属工具授权')
  } else {
    parts.push('专属工具：' + specific.map((g) => {
      if (!g.expired) {
        return g.toolName + (g.expireAt ? '（到期 ' + g.expireAt + '）' : '（永久有效）')
      }
      return g.toolName + '（已过期' + (g.expireAt ? ' ' + g.expireAt : '') + '）'
    }).join('、'))
  }
  return parts.join('；')
}

/** 徽标：封禁优先于审核态（后端 badgeText 已算好，这里兜底） */
function tagType(row) {
  if (row && row.banned) return 'danger'
  const status = row && row.status
  if (status === 'pending') return 'warning'
  if (status === 'approved') return 'success'
  if (status === 'rejected') return 'info'
  return 'info'
}

function showCount(value) {
  return value === null || value === undefined ? '—' : String(value)
}

/** 后端错误原文优先（{"error":"..."}），没拿到才用兜底文案 */
function errorText(err, fallback) {
  if (err && err.message) return String(err.message)
  return fallback
}

function unwrap(res) {
  return res && res.data ? res.data : res
}

async function loadStats() {
  try {
    const data = unwrap(await getAppUserStats())
    if (data && typeof data === 'object') {
      stats.total = Number(data.total || 0)
      stats.pending = Number(data.pending || 0)
      stats.approved = Number(data.approved || 0)
      stats.rejected = Number(data.rejected || 0)
      stats.banned = Number(data.banned || 0)
      stats.newToday = Number(data.newToday || 0)
      stats.activeRecently = Number(data.activeRecently || 0)
    }
  } catch (e) {
    // 统计失败不影响列表：只是卡片数字不更新
  }
}

async function loadList() {
  loading.value = true
  pageError.value = ''
  try {
    const data = unwrap(
      await listAppUsers({
        status: query.status || undefined,
        keyword: query.keyword || undefined,
        page: query.page,
        size: query.size
      })
    )
    rows.value = Array.isArray(data.rows) ? data.rows : []
    total.value = Number(data.total || 0)
  } catch (e) {
    rows.value = []
    total.value = 0
    pageError.value = errorText(e, '列表加载失败，请稍后重试')
    ElMessage.error(pageError.value)
  } finally {
    loading.value = false
  }
}

async function loadAll() {
  await Promise.all([loadList(), loadStats()])
}

function handleQuery() {
  query.page = 1
  loadList()
}

function handleReset() {
  query.status = ''
  query.keyword = ''
  query.page = 1
  loadAll()
}

/** 点统计卡片筛选；点「总数」或再点同一张卡 = 回到全部 */
function filterByCard(key) {
  query.status = query.status === key ? '' : key
  query.page = 1
  loadAll()
}

/** 写操作后统一刷新：当前页 + 统计（不本地改行，保证刷新后状态保持） */
async function afterWrite() {
  await loadAll()
}

/** 「更多」菜单只放状态流转/危险操作：封禁 / 撤销为待审核 / 删除；资料、密码、工具权限已并入详情弹窗 */
async function handleRowCommand(command, row) {
  if (command === 'ban') return openBan(row)
  if (command === 'pending') return handleReset2Pending(row)
  if (command === 'delete') return handleDelete(row)
}

/* ------------------------------------------------ 2027-01-01 工具可见权限（按用户选工具，详情弹窗「工具权限」页签） */

/**
 * 加载某用户的工具权限（只列 visibility='2' 的工具）：
 *   · 工具清单 = 管理端工具列表里 visibility='2' 的那批（tool_info 只有个位数，一次 pageSize=100 拉全）；
 *   · 用户已有授权 = GET /qtool/grant/by-user/{userId}（含过期行，过期的不勾选）；
 *   · 保存 = POST /qtool/grant/save-by-user，全量覆盖该用户的白名单；
 *   · 站长永远全可见，直接跳过接口并在页签里显示说明。
 */
async function loadToolGrantForDetail(user) {
  if (!user || user.id == null) return
  const uid = user.id
  const seq = ++grantLoadSeq
  toolGrantLoadedId.value = uid
  toolGrantTools.value = []
  toolGrantToolIds.value = []
  toolGrantExpireAt.value = null
  if (isOwnerRow(user)) {
    toolGrantLoading.value = false
    return
  }
  toolGrantLoading.value = true
  try {
    const [toolsRes, grantsRes] = await Promise.all([
      listInfo({ pageNum: 1, pageSize: 100, visibility: '2' }),
      listUserGrants(uid)
    ])
    if (seq !== grantLoadSeq || !detailVisible.value || !detail.value || detail.value.id !== uid) return
    const tools = Array.isArray(toolsRes.rows) ? toolsRes.rows : []
    const grants = Array.isArray(grantsRes.data) ? grantsRes.data : []
    const byTool = new Map(grants.map(g => [g.toolId, g]))
    const active = grants.filter(g => !g.expired)
    toolGrantTools.value = tools.map(t => {
      const g = byTool.get(t.id)
      return { id: t.id, toolName: t.toolName, toolRoute: t.toolRoute, expiredForUser: !!(g && g.expired) }
    })
    toolGrantToolIds.value = active.map(g => g.toolId)
    const expires = new Set(active.map(g => g.expireAt || ''))
    toolGrantExpireAt.value = active.length > 0 && expires.size === 1 ? (active[0].expireAt || null) : null
  } catch (e) {
    if (seq === grantLoadSeq) {
      toolGrantLoadedId.value = null
      ElMessage.error('加载工具权限失败：' + errorText(e, '请求失败'))
    }
  } finally {
    if (seq === grantLoadSeq) toolGrantLoading.value = false
  }
}

function handleDetailTabChange(name) {
  if (name === 'grant' && detail.value && toolGrantLoadedId.value !== detail.value.id) {
    loadToolGrantForDetail(detail.value)
  }
}

function toggleToolGrantTool(toolId, checked) {
  if (checked) {
    if (!toolGrantToolIds.value.includes(toolId)) toolGrantToolIds.value = [...toolGrantToolIds.value, toolId]
  } else {
    toolGrantToolIds.value = toolGrantToolIds.value.filter(id => id !== toolId)
  }
}

async function submitToolGrant() {
  const target = detail.value
  if (!target || target.id == null || isOwnerRow(target)) return
  toolGrantSaving.value = true
  try {
    const res = await saveUserGrants({
      userId: target.id,
      toolIds: toolGrantToolIds.value,
      expireAt: toolGrantExpireAt.value || null
    })
    const saved = res && res.data != null ? res.data : toolGrantToolIds.value.length
    ElMessage.success('已保存，「' + target.username + '」当前专属工具 ' + saved + ' 个')
  } catch (e) {
    ElMessage.error('保存失败：' + errorText(e, '请求失败'))
  } finally {
    toolGrantSaving.value = false
  }
}

/* ------------------------------------------------ P5.89 角色（两档：user 普通用户 / owner 站长） */

/** 角色徽标色：站长醒目（warning），普通用户中性 */
function roleTagType(role) {
  return role === 'owner' ? 'warning' : 'info'
}

function roleText(role) {
  return role === 'owner' ? '站长' : '普通用户'
}

/** 站长行不显示状态流转/危险操作（只留「详情」），避免误封/误删站长账号 */
function isOwnerRow(row) {
  return !!(row && row.role === 'owner')
}

/**
 * 行内切换角色（需 app:user:edit）：
 *   · 先确认（升站长 = 拿到站端 full 权限，降级 = 回到三档策略，都是影响面很大的动作）；
 *   · 提交后用 afterWrite() 重新拉当前页 + 统计，不本地改行（刷新后状态与库一致）；
 *   · 唯一 owner 降级由后端 400 拒绝，原文（含「请先把另一个账号设为站长」）直接弹出来。
 * select 用 :model-value + @change 而不是 v-model：取消 / 失败时不必回滚本地值。
 */
/** P6.26：改「可见内容上限」——下拉即生效，不需要二次确认（失败不写回本地） */
async function handleMaxRatingChange(row, value) {
  if (!row || !value || row.maxRating === value) return
  try {
    await updateAppUserMaxRating(row.id, value)
    row.maxRating = value
    ElMessage.success('「' + row.username + '」可见内容已设为' + maxRatingText(value))
  } catch (e) {
    ElMessage.error('设置失败：' + ((e && e.message) || '请求失败'))
  }
}

function maxRatingText(v) {
  return v === 'general' ? '大众级' : v === 'guidance' ? '家长指导级' : '限制级'
}

async function handleRoleChange(row, role) {
  if (!row || !role || row.role === role) return
  const next =
    role === 'owner'
      ? '站长（拥有站端 full 权限：无视编辑策略三档，人物卡背景等调整可持久化到服务端）'
      : '普通用户（按编辑策略三档：off / local 时站端写接口 403）'
  try {
    await ElMessageBox.confirm('把「' + row.username + '」设为' + next + '？', '切换角色', {
      type: 'warning',
      confirmButtonText: '确认',
      cancelButtonText: '取消'
    })
  } catch (e) {
    return
  }
  try {
    const res = unwrap(await updateAppUserRole(row.id, role))
    const changed = res && res.changed === false
    ElMessage.success(changed ? '「' + row.username + '」已经是' + roleText(role) : '已把「' + row.username + '」设为' + roleText(role))
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '切换角色失败'))
  }
}

async function handleApprove(row) {
  try {
    await approveAppUser(row.id)
    ElMessage.success('已通过：' + row.username)
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '通过失败'))
  }
}

function openReject(row) {
  rejectRow.value = row
  rejectNote.value = ''
  rejectError.value = ''
  rejectVisible.value = true
}

async function submitReject() {
  const note = (rejectNote.value || '').trim()
  if (!note) {
    rejectError.value = '请填写拒绝原因（用户登录时会看到）'
    return
  }
  rejectSaving.value = true
  rejectError.value = ''
  try {
    await rejectAppUser(rejectRow.value.id, note)
    rejectVisible.value = false
    ElMessage.success('已拒绝：' + rejectRow.value.username)
    await afterWrite()
  } catch (e) {
    rejectError.value = errorText(e, '拒绝失败')
  } finally {
    rejectSaving.value = false
  }
}

async function handleReset2Pending(row) {
  try {
    await ElMessageBox.confirm(
      '把账号 ' + row.username + ' 撤销为待审核？撤销后该账号立即无法登录。',
      '撤销为待审核',
      { type: 'warning', confirmButtonText: '撤销', cancelButtonText: '取消' }
    )
  } catch (e) {
    return
  }
  try {
    await setAppUserStatus(row.id, 'pending')
    ElMessage.success('已撤销为待审核：' + row.username)
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '撤销失败'))
  }
}

/* ---------------------------------------------------------------- 编辑资料（详情弹窗「资料」页签） */
function syncEditForm(row) {
  editForm.nickname = (row && row.nickname) || ''
  editForm.avatar = (row && row.avatar) || ''
  editForm.adminNote = (row && row.adminNote) || ''
}

function beforeAvatarUpload(file) {
  const name = (file && file.name) || ''
  const typeOk = ['image/jpeg', 'image/png', 'image/webp'].includes(file && file.type) ||
    /\.(jpe?g|png|webp)$/i.test(name)
  if (!typeOk) {
    ElMessage.error('只能上传 JPG / PNG / WebP 图片')
    return false
  }
  if (file.size > 2 * 1024 * 1024) {
    ElMessage.error('头像图片不能超过 2MB')
    return false
  }
  avatarUploading.value = true
  return true
}

function handleAvatarSuccess(res) {
  avatarUploading.value = false
  if (res && res.code === 200 && res.fileName) {
    editForm.avatar = res.fileName
    editError.value = ''
    ElMessage.success('头像已上传，点击「保存资料」后生效')
    return
  }
  ElMessage.error((res && res.msg) || '头像上传失败')
}

function handleAvatarError() {
  avatarUploading.value = false
  ElMessage.error('头像上传失败，请检查网络或登录状态')
}

function removeAvatar() {
  editForm.avatar = ''
}

async function refreshDetailById(id) {
  try {
    const data = unwrap(await getAppUser(id))
    if (data && typeof data === 'object' && detailVisible.value && detail.value && detail.value.id === id) {
      detail.value = data
      return data
    }
  } catch (e) {
    // 详情刷新失败不打断主流程
  }
  return null
}

async function submitEdit() {
  const target = detail.value
  if (!target || target.id == null) return
  const nickname = (editForm.nickname || '').trim()
  if (!nickname) {
    editError.value = '昵称不能为空'
    return
  }
  editSaving.value = true
  editError.value = ''
  try {
    await updateAppUser(target.id, {
      nickname,
      avatar: editForm.avatar || '',
      adminNote: editForm.adminNote || ''
    })
    ElMessage.success('资料已保存：' + target.username)
    await afterWrite()
    // 列表刷新完后，再刷新详情里的昵称/头像/备注（不关闭弹窗，留在「资料」页签）
    const data = await refreshDetailById(target.id)
    if (data) syncEditForm(data)
  } catch (e) {
    editError.value = errorText(e, '保存失败')
  } finally {
    editSaving.value = false
  }
}

/* ---------------------------------------------------------------- 重置密码（详情弹窗「安全」页签） */
const PWD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'

function randomPasswordChar() {
  const buf = new Uint32Array(1)
  if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
    window.crypto.getRandomValues(buf)
    return PWD_CHARS.charAt(buf[0] % PWD_CHARS.length)
  }
  return PWD_CHARS.charAt(Math.floor(Math.random() * PWD_CHARS.length))
}

/** 新需求：随机生成按钮只负责填两个框并切明文，不直接提交；管理员确认后再点「确认重置」 */
function fillGeneratedPassword() {
  let generated = ''
  do {
    generated = ''
    for (let i = 0; i < 12; i += 1) generated += randomPasswordChar()
  } while (!/[A-Za-z]/.test(generated) || !/[0-9]/.test(generated))
  pwdInput.value = generated
  pwdConfirm.value = generated
  pwdVisible.value = true
  pwdConfirmVisible.value = true
  pwdError.value = ''
}

async function submitResetPwd() {
  const target = detail.value
  if (!target || target.id == null) return
  const typed = (pwdInput.value || '').trim()
  const confirmed = (pwdConfirm.value || '').trim()
  if (!typed) {
    pwdError.value = '请输入新密码'
    return
  }
  if (typed.length < 8 || typed.length > 64) {
    pwdError.value = '密码长度必须是 8~64 位'
    return
  }
  if (!/[A-Za-z]/.test(typed) || !/[0-9]/.test(typed)) {
    pwdError.value = '密码必须同时包含字母和数字'
    return
  }
  if (!confirmed) {
    pwdError.value = '请再次输入新密码'
    return
  }
  if (typed !== confirmed) {
    pwdError.value = '两次输入的密码不一致'
    return
  }
  try {
    await ElMessageBox.confirm(
      '确认重置 ' + target.username + ' 的密码？旧密码立即失效，该账号所有会话会被撤销。',
      '二次确认',
      { type: 'warning', confirmButtonText: '确认重置', cancelButtonText: '取消' }
    )
  } catch (e) {
    return
  }
  pwdSaving.value = true
  pwdError.value = ''
  try {
    const data = unwrap(await resetAppUserPassword(target.id, typed))
    if (detailVisible.value && detail.value && detail.value.id === target.id) {
      pwdRevoked.value = Number((data && data.sessionsRevoked) || 0)
      pwdResult.value = (data && data.password) || typed
      pwdInput.value = ''
      pwdConfirm.value = ''
      pwdVisible.value = false
      pwdConfirmVisible.value = false
    }
    ElMessage.success('密码已重置：' + target.username)
    await loadStats()
  } catch (e) {
    pwdError.value = errorText(e, '重置失败')
  } finally {
    pwdSaving.value = false
  }
}

async function copyPassword() {
  const value = pwdResult.value
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    ElMessage.success('已复制到剪贴板')
  } catch (e) {
    // 非安全上下文 / 无剪贴板权限：退回手选，不假装成功
    ElMessage.warning('浏览器不允许自动复制，请手动选中密码复制')
  }
}

/* ---------------------------------------------------------------- 封禁 / 解封 */
function openBan(row) {
  banRow.value = row
  banReason.value = ''
  banError.value = ''
  banVisible.value = true
}

async function submitBan() {
  banSaving.value = true
  banError.value = ''
  try {
    await banAppUser(banRow.value.id, (banReason.value || '').trim() || undefined)
    banVisible.value = false
    ElMessage.success('已封禁：' + banRow.value.username)
    await afterWrite()
  } catch (e) {
    banError.value = errorText(e, '封禁失败')
  } finally {
    banSaving.value = false
  }
}

async function handleUnban(row) {
  try {
    await ElMessageBox.confirm(
      '解封账号 ' + row.username + '？解封后会回到封禁前的审核状态。',
      '解封',
      { type: 'warning', confirmButtonText: '解封', cancelButtonText: '取消' }
    )
  } catch (e) {
    return
  }
  try {
    await unbanAppUser(row.id)
    ElMessage.success('已解封：' + row.username)
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '解封失败'))
  }
}

/* ---------------------------------------------------------------- 删除 */
async function handleDelete(row) {
  let input
  try {
    const res = await ElMessageBox.prompt(
      '真删除后不可恢复（会话 / 登录身份一并清理）。请输入用户名 ' + row.username + ' 以确认：',
      '删除账号 ' + row.username,
      {
        type: 'error',
        confirmButtonText: '确认删除',
        cancelButtonText: '取消',
        inputPlaceholder: row.username,
        inputValidator: (value) => (value === row.username ? true : '用户名不匹配')
      }
    )
    input = res.value
  } catch (e) {
    return
  }
  if (input !== row.username) return
  try {
    const data = unwrap(await deleteAppUser(row.id))
    ElMessage.success('已删除：' + ((data && data.username) || row.username))
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '删除失败'))
  }
}

/* ---------------------------------------------------------------- 批量 */
function selectedIds() {
  return selection.value.map((r) => r.id)
}

async function handleBatchApprove() {
  const ids = selection.value.filter((r) => r.status !== 'approved').map((r) => r.id)
  if (!ids.length) return
  batchLoading.value = true
  try {
    const data = unwrap(await batchApproveAppUsers(ids))
    ElMessage.success('批量通过完成：' + ((data && data.changed) || 0) + ' 个')
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '批量通过失败'))
  } finally {
    batchLoading.value = false
  }
}

async function handleBatchBan() {
  const ids = selection.value.filter((r) => !r.banned).map((r) => r.id)
  if (!ids.length) {
    ElMessage.warning('选中的账号都已封禁')
    return
  }
  let reason = ''
  try {
    const res = await ElMessageBox.prompt('批量封禁 ' + ids.length + ' 个账号，原因（可选）：', '批量封禁', {
      confirmButtonText: '确认封禁',
      cancelButtonText: '取消',
      inputPlaceholder: '例如：批量注册的垃圾账号'
    })
    reason = (res.value || '').trim()
  } catch (e) {
    return
  }
  batchLoading.value = true
  try {
    const data = unwrap(await batchBanAppUsers(ids, reason || undefined))
    ElMessage.success('批量封禁完成：' + ((data && data.changed) || 0) + ' 个')
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '批量封禁失败'))
  } finally {
    batchLoading.value = false
  }
}

async function handleBatchUnban() {
  const ids = selection.value.filter((r) => r.banned).map((r) => r.id)
  if (!ids.length) {
    ElMessage.warning('选中的账号都没有被封禁')
    return
  }
  try {
    await ElMessageBox.confirm('解封 ' + ids.length + ' 个账号？', '批量解封', {
      type: 'warning',
      confirmButtonText: '解封',
      cancelButtonText: '取消'
    })
  } catch (e) {
    return
  }
  batchLoading.value = true
  try {
    const data = unwrap(await batchUnbanAppUsers(ids))
    ElMessage.success('批量解封完成：' + ((data && data.changed) || 0) + ' 个')
    await afterWrite()
  } catch (e) {
    ElMessage.error(errorText(e, '批量解封失败'))
  } finally {
    batchLoading.value = false
  }
}

/* ---------------------------------------------------------------- 详情（概览/资料/安全/工具权限合一） */
async function openDetail(row) {
  grantLoadSeq += 1
  detail.value = row
  detailTab.value = 'overview'
  syncEditForm(row)
  editError.value = ''
  avatarUploading.value = false
  pwdInput.value = ''
  pwdConfirm.value = ''
  pwdVisible.value = false
  pwdConfirmVisible.value = false
  pwdResult.value = ''
  pwdRevoked.value = 0
  pwdError.value = ''
  toolGrantLoadedId.value = null
  toolGrantTools.value = []
  toolGrantToolIds.value = []
  toolGrantExpireAt.value = null
  toolGrantLoading.value = false
  toolGrantSaving.value = false
  detailVisible.value = true
  const uid = row.id
  const snapshot = JSON.stringify({ nickname: editForm.nickname, avatar: editForm.avatar, adminNote: editForm.adminNote })
  try {
    const data = unwrap(await getAppUser(uid))
    if (data && typeof data === 'object' && detailVisible.value && detail.value && detail.value.id === uid) {
      detail.value = data
      // 用户还没改过资料页签时，补全列表接口不带的 avatar/adminNote（并同步详情里的昵称等）
      if (JSON.stringify({ nickname: editForm.nickname, avatar: editForm.avatar, adminNote: editForm.adminNote }) === snapshot) {
        syncEditForm(data)
      }
      if (detailTab.value === 'grant' && toolGrantLoadedId.value !== uid) {
        loadToolGrantForDetail(data)
      }
    }
  } catch (e) {
    // 详情拿不到就展示列表行里的字段，不打断
  }
}

function onDetailClosed() {
  if (detailVisible.value) return
  grantLoadSeq += 1
  detail.value = null
  detailTab.value = 'overview'
  editError.value = ''
  avatarUploading.value = false
  pwdInput.value = ''
  pwdConfirm.value = ''
  pwdVisible.value = false
  pwdConfirmVisible.value = false
  pwdResult.value = ''
  pwdRevoked.value = 0
  pwdError.value = ''
  toolGrantLoadedId.value = null
  toolGrantTools.value = []
  toolGrantToolIds.value = []
  toolGrantExpireAt.value = null
  toolGrantLoading.value = false
  toolGrantSaving.value = false
}

onMounted(() => {
  window.addEventListener('resize', onResize)
  loadAll()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
})
</script>

<style scoped lang="scss">
.app-user-page {
  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .page-title {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }
  .page-sub {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  /* 统计卡片：亮暗都靠 element-plus 变量，不写死颜色 */
  .stats-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(112px, 1fr));
    gap: 10px;
    margin-bottom: 14px;
  }
  .stat-card {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border: 1px solid var(--el-border-color-light);
    border-radius: 8px;
    background: var(--el-bg-color-overlay);
    cursor: pointer;
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
    &:hover {
      border-color: var(--el-color-primary-light-5);
    }
    &.active {
      border-color: var(--el-color-primary);
      box-shadow: 0 0 0 1px var(--el-color-primary-light-7) inset;
    }
    .stat-value {
      font-size: 20px;
      font-weight: 600;
      line-height: 1.2;
      font-variant-numeric: tabular-nums;
      color: var(--el-text-color-primary);
    }
    .stat-label {
      font-size: 12px;
      color: var(--el-text-color-secondary);
    }
    &.tone-pending .stat-value {
      color: var(--el-color-warning);
    }
    &.tone-approved .stat-value {
      color: var(--el-color-success);
    }
    &.tone-rejected .stat-value {
      color: var(--el-text-color-secondary);
    }
    &.tone-banned .stat-value {
      color: var(--el-color-danger);
    }
  }

  .filter-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
  }
  .batch-bar {
    margin-left: auto;
  }
  .status-select {
    width: 180px;
  }
  .kw-input {
    width: 200px;
  }
  .user-table {
    width: 100%;
    /* 单元格左右内边距收到 8px：11 列（含新增 3 列 + 300px 操作列）在 1440 视口下仍不横滚 */
    :deep(.cell) {
      padding-left: 8px;
      padding-right: 8px;
    }
  }
  .mono {
    font-variant-numeric: tabular-nums;
    color: var(--el-text-color-regular);
  }
  /* 时间戳两行（日期 / 时分秒）：96px 装得下，比原来 160px 省 128px；文本内容不变（只按空格折行） */
  .dt {
    display: inline-block;
    max-width: 100%;
    font-size: 12px;
    line-height: 1.25;
    white-space: normal;
    word-break: keep-all;
    overflow-wrap: normal;
  }
  .num {
    font-variant-numeric: tabular-nums;
  }
  .ban-reason {
    color: var(--el-color-danger);
  }
  .u-name {
    font-weight: 500;
  }
  /* P5.89：角色列的行内下拉 —— 118px 列宽里放得下「普通用户」四个字，窄屏表格本来就横向滚动 */
  .role-select {
    width: 104px;
  }
  /* 操作列：按钮宽度随文字自适应（不再等宽 52px），间距 6px 用 flex gap；
     外露按钮按状态只有 2~4 个，其余收进「更多」，列宽 220px 不再挤压其它列 */
  .ops-row {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: flex-start;
    gap: 6px;
  }
  .op-btn {
    width: auto;
    min-width: 44px;
    height: 28px;
    min-height: 28px;
    margin: 0;
    padding: 0 8px;
    font-size: 12px;
    line-height: 1;
  }
  .op-more-btn {
    padding: 0 7px;
  }
  .op-btn + .op-btn {
    margin-left: 0;
  }
  .op-more {
    margin: 0;
    vertical-align: middle;
  }
  .op-caret {
    margin-left: 2px;
    font-size: 11px;
  }
  .pager {
    margin-top: 12px;
    justify-content: flex-end;
  }
}

/* 2027-01-01 修复：下列弹窗样式必须放在 .app-user-page 外面。
   详情/拒绝/封禁弹窗带 append-to-body 会被 teleport 到 body，不再是 .app-user-page 后代；
   之前 scoped SCSS 全嵌在 .app-user-page 里，选择器匹配不到，头部身份条竖排、按钮左对齐全失效。 */
.dlg-tip {
    margin: 0 0 10px;
    color: var(--el-text-color-regular);
  }
  .dlg-error {
    margin: 8px 0 0;
    color: var(--el-color-danger);
  }
  .pwd-result {
    margin-top: 8px;
    padding: 10px;
    border: 1px dashed var(--el-color-primary-light-5);
    border-radius: 6px;
    background: var(--el-fill-color-lighter);
  }
  .pwd-result-title {
    margin: 0 0 6px;
    font-size: 13px;
    color: var(--el-text-color-regular);
  }
  .pwd-result-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .pwd-result-row code {
    font-size: 15px;
    font-weight: 600;
    letter-spacing: 0.5px;
    color: var(--el-color-primary);
    word-break: break-all;
  }
  .pwd-hint {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
  .identity-block {
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin-top: 10px;
    font-size: 12px;
  }
  .identity-label {
    flex: 0 0 auto;
    color: var(--el-text-color-secondary);
  }
  .identity-line {
    display: block;
    color: var(--el-text-color-regular);
  }
  .identity-empty {
    color: var(--el-text-color-secondary);
  }

  /* 窄屏（375）：筛选纵向排、卡片两列、表格横向滚动（不挤掉操作列） */
  @media (max-width: 768px) {
    .filter-bar {
      display: block;
    }
    /* block 之后 inline 表单不会自己撑满：否则 select / input 只剩内容宽度，看起来像坏掉 */
    .filter-bar :deep(.el-form-item) {
      display: block;
      width: 100%;
      margin-right: 0;
    }
    .status-select,
    .kw-input {
      width: 100%;
    }
    .batch-bar {
      margin-left: 0;
    }
    .stats-row {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .user-table {
      overflow-x: auto;
    }
    .pager {
      justify-content: center;
      flex-wrap: wrap;
    }
  }

/* 2027-01-01 列表「用户」列：头像 + 昵称主行 + @用户名次行（合并原用户名/昵称两列） */
.user-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.user-avatar {
  flex: 0 0 auto;
  background: var(--el-fill-color);
  color: var(--el-text-color-primary);
  font-size: 12px;
  font-weight: 600;
}
.user-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.3;
}
.user-nickname {
  font-weight: 500;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.user-account {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 工具权限列：公开/专属标签自动换行，过长时 tooltip 给出完整明细 */
.tool-access-cell {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.tool-access-cell .el-tag.is-expired {
  color: var(--el-text-color-placeholder);
}

/* 详情头部：身份条横排（修复 teleport 后样式丢失） */
.detail-panel {
  min-width: 0;
}
.detail-hero {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 12px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.detail-avatar {
  flex: 0 0 auto;
  background: var(--el-fill-color);
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.detail-hero-main {
  min-width: 0;
}
.detail-hero-name {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--el-text-color-primary);
}
.detail-hero-account {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.detail-hero-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 4px;
}
.detail-tabs {
  :deep(.el-tabs__header) {
    margin-bottom: 12px;
  }
  :deep(.el-tabs__nav-wrap::after) {
    background-color: var(--el-border-color-lighter);
  }
}
.detail-pane {
  min-height: 180px;
}
.pane-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.grant-owner-tip {
  padding: 18px 12px;
  border: 1px dashed var(--el-border-color);
  border-radius: 6px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  text-align: center;
}
.grant-pane-body {
  min-height: 160px;
}
.detail-section + .detail-section {
  margin-top: 16px;
}
.section-title {
  margin: 0 0 8px;
  padding-left: 8px;
  border-left: 3px solid var(--el-color-primary);
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  color: var(--el-text-color-primary);
}
.stat-cell {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.stat-hint {
  font-size: 14px;
  color: var(--el-text-color-secondary);
  cursor: help;
  &:hover {
    color: var(--el-color-primary);
  }
}

/* 审核人：头像 + 名称/@用户名 + 角色/部门/ID */
.reviewer-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.reviewer-avatar {
  flex: 0 0 auto;
  background: var(--el-fill-color);
  color: var(--el-text-color-primary);
  font-size: 11px;
  font-weight: 600;
}
.reviewer-meta {
  min-width: 0;
}
.reviewer-name {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--el-text-color-primary);
}
.reviewer-account {
  margin-left: 5px;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
.reviewer-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
}
.reviewer-dept,
.reviewer-id {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* 资料页签：头像上传控件 */
.avatar-uploader-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.avatar-uploader :deep(.el-upload) {
  display: block;
}
.avatar-upload-trigger {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px 6px 6px;
  border: 1px dashed var(--el-border-color);
  border-radius: 999px;
  cursor: pointer;
  transition: border-color 0.16s ease, background-color 0.16s ease;
  &:hover {
    border-color: var(--el-color-primary);
    background: var(--el-fill-color-lighter);
  }
}
.edit-avatar-preview {
  flex: 0 0 auto;
  background: var(--el-fill-color);
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.avatar-upload-action {
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.avatar-upload-hint {
  width: 100%;
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

/* 安全页签：双密码输入框 + 显示/隐藏 + 独立随机生成按钮 */
.pwd-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  width: 100%;
}
.pwd-row .el-input {
  flex: 1 1 180px;
  min-width: 0;
}
.pwd-eye-btn,
.pwd-generate-btn {
  flex: 0 0 auto;
  margin-left: 0;
}
.pwd-eye-btn .el-icon {
  margin-right: 4px;
}

/* 2027-01-01 工具可见权限弹窗：工具勾选列表 + 到期时间行 */
.grant-empty {
  padding: 12px 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.grant-tool-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 10px 0 14px;
}
.grant-tool-list .el-checkbox {
  height: auto;
  margin-right: 0;
}
.grant-tool-name {
  font-weight: 600;
}
.grant-tool-route {
  margin: 0 6px 0 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.grant-expire-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.grant-expire-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}
</style>

<style lang="scss">
/* 详情弹窗 append-to-body：scoped 选择器够不到，这里用唯一的 .detail-dialog 类兜住
   375 窄屏下内容会比视口高，给 body 定高内滚，标题栏与「关闭」按钮始终可见 */
.detail-dialog {
  .el-dialog__body {
    max-height: 70vh;
    overflow-y: auto;
  }
}
/* 「更多」菜单下拉挂在 body 上，危险操作（封禁/删除）用红色区分，避免和普通状态操作混在一起 */
.app-user-more-menu {
  .menu-danger {
    color: var(--el-color-danger);
  }
  .el-dropdown-menu__item.menu-danger:not(.is-disabled):hover,
  .el-dropdown-menu__item.menu-danger:not(.is-disabled):focus {
    color: var(--el-color-danger);
    background-color: var(--el-color-danger-light-9);
  }
}
</style>
