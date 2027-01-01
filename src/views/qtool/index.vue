<template>
  <div class="app-container">
    <el-form :model="queryParams" ref="queryRef" :inline="true" v-show="showSearch" label-width="68px">
      <el-form-item label="工具名称" prop="toolName">
        <el-input
          v-model="queryParams.toolName"
          placeholder="请输入工具名称"
          clearable
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="工具描述" prop="toolDesc">
        <el-input
          v-model="queryParams.toolDesc"
          placeholder="请输入工具描述"
          clearable
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="前端访问路由" prop="toolRoute">
        <el-input
          v-model="queryParams.toolRoute"
          placeholder="请输入前端访问路由"
          clearable
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="分类" prop="category">
        <el-select v-model="queryParams.category" placeholder="选择分类" clearable style="width: 180px">
          <el-option v-for="c in CATEGORY_OPTIONS" :key="c.value" :label="c.label" :value="c.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="图标名称" prop="icon">
        <el-input
          v-model="queryParams.icon"
          placeholder="请输入图标名称"
          clearable
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item label="显示顺序" prop="sort">
        <el-input
          v-model="queryParams.sort"
          placeholder="请输入显示顺序"
          clearable
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" icon="Search" @click="handleQuery">搜索</el-button>
        <el-button icon="Refresh" @click="resetQuery">重置</el-button>
      </el-form-item>
    </el-form>

    <el-row :gutter="10" class="mb8">
      <el-col :span="1.5">
        <el-button
          type="primary"
          plain
          icon="Plus"
          @click="handleAdd"
          v-hasPermi="['qtool:admin:add']"
        >新增</el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="success"
          plain
          icon="Edit"
          :disabled="single"
          @click="handleUpdate"
          v-hasPermi="['qtool:admin:edit']"
        >修改</el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="danger"
          plain
          icon="Delete"
          :disabled="multiple"
          @click="handleDelete"
          v-hasPermi="['qtool:admin:remove']"
        >删除</el-button>
      </el-col>
      <el-col :span="1.5">
        <el-button
          type="warning"
          plain
          icon="Download"
          @click="handleExport"
          v-hasPermi="['qtool:admin:export']"
        >导出</el-button>
      </el-col>
      <right-toolbar v-model:showSearch="showSearch" @queryTable="getList"></right-toolbar>
    </el-row>

    <el-table v-loading="loading" :data="infoList" @selection-change="handleSelectionChange"
          :tooltip-options="{ appendTo: 'body' }">
      <el-table-column type="selection" width="55" align="center" />
      <el-table-column label="工具ID" align="center" prop="id" />
      <el-table-column label="工具名称" align="center" prop="toolName" />
      <el-table-column label="工具描述" align="center" prop="toolDesc" min-width="180" show-overflow-tooltip />
      <el-table-column label="前端访问路由" align="center" prop="toolRoute" min-width="170">
        <template #default="scope">
          <!-- 前台与后台同源（nginx / 8080 统一入口），拼上站点源即可直接在新标签页打开 -->
          <el-link
            v-if="scope.row.toolRoute"
            type="primary"
            :underline="false"
            :href="resolveToolUrl(scope.row.toolRoute)"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ scope.row.toolRoute }}
          </el-link>
          <span v-else>-</span>
        </template>
      </el-table-column>
      <el-table-column label="分类" align="center" prop="category" width="110">
        <template #default="scope">
          <!-- P6.262：分类由这里维护，站点工具页直接读它（不再按 id 硬编码） -->
          <el-tag v-if="scope.row.category" size="small" effect="plain">{{ categoryLabel(scope.row.category) }}</el-tag>
          <span v-else class="text-muted">未分类</span>
        </template>
      </el-table-column>
      <el-table-column label="图标" align="center" prop="icon" min-width="140">
        <template #default="scope">
          <span class="tool-icon-cell">
            <!-- 一、Element Plus 图标：若依在 main.js 里把所有 EP 图标注册为全局组件，
                 因此存 'Document' / 'EditPen' / 'Key' 这类名字时可直接用 <component :is> -->
            <el-icon v-if="isGlobalIcon(scope.row.icon)" :size="16">
              <component :is="scope.row.icon" />
            </el-icon>
            <!-- 二、若依 SVG 图标（src/assets/icons/svg），如 list / build / image -->
            <svg-icon v-else-if="scope.row.icon" :icon-class="scope.row.icon" />
            <!-- 三、都匹配不上时只显示名称，避免出现空白单元格 -->
            <span class="tool-icon-name">{{ scope.row.icon || '-' }}</span>
          </span>
        </template>
      </el-table-column>
      <el-table-column label="显示顺序" align="center" prop="sort" min-width="90" />
      <!-- 访问次数来自 tool_visit 埋点统计（后端列表 SQL 的子查询），未访问过显示 0 -->
      <el-table-column label="访问次数" align="center" prop="visitCount" min-width="100">
        <template #default="scope">
          <span :class="{ 'visit-zero': !scope.row.visitCount }">{{ scope.row.visitCount ?? 0 }}</span>
        </template>
      </el-table-column>
      <el-table-column label="状态" align="center" prop="status">
        <template #default="scope">
          <el-tag :type="scope.row.status === '0' ? 'success' : 'info'" size="small">
            {{ scope.row.status === '0' ? '正常' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <!-- 2027-01-01 工具可见权限：三档（公开 / 登录可见 / 指定用户），默认公开 -->
      <el-table-column label="可见范围" align="center" prop="visibility" width="110">
        <template #default="scope">
          <el-tag :type="visibilityTagType(scope.row.visibility)" size="small" effect="plain">
            {{ visibilityLabel(scope.row.visibility) }}
          </el-tag>
        </template>
      </el-table-column>
      <!-- P6.118：原来没给宽度也没固定，列宽总和超出容器时这一列被挤压，
           右侧"详情/修改/删除"只露出半截（实测 body 1055 > wrapper 1040） -->
      <el-table-column label="操作" align="center" width="230" fixed="right" class-name="small-padding fixed-width">
        <template #default="scope">
          <el-button link type="primary" icon="View" @click="handleViewData(scope.row)" v-hasPermi="['qtool:admin:query']">详情</el-button>
          <el-button link type="primary" icon="Edit" @click="handleUpdate(scope.row)" v-hasPermi="['qtool:admin:edit']">修改</el-button>
          <el-button link type="primary" icon="Delete" @click="handleDelete(scope.row)" v-hasPermi="['qtool:admin:remove']">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    
    <pagination
      v-show="total>0"
      :total="total"
      v-model:page="queryParams.pageNum"
      v-model:limit="queryParams.pageSize"
      @pagination="getList"
    />

    <!-- 工具信息详情抽屉 -->
    <info-view-drawer ref="infoViewRef" />
    <!-- 添加或修改工具信息对话框 -->
    <el-dialog :title="title" v-model="open" width="500px" append-to-body>
      <el-form ref="infoRef" :model="form" :rules="rules" label-width="100px">
        <el-row>
          <el-col :span="24">
            <el-form-item label="工具名称" prop="toolName">
              <el-input v-model="form.toolName" placeholder="请输入工具名称" />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="工具描述" prop="toolDesc">
              <el-input v-model="form.toolDesc" placeholder="请输入工具描述" />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="分类" prop="category">
              <el-select v-model="form.category" placeholder="选择分类" clearable style="width: 180px">
                <el-option v-for="c in CATEGORY_OPTIONS" :key="c.value" :label="c.label" :value="c.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="前端访问路由" prop="toolRoute">
              <el-input v-model="form.toolRoute" placeholder="请输入前端访问路由" />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="图标" prop="icon">
              <!-- Element Plus 图标选择器：下拉项带图标预览，支持输入关键字过滤 -->
              <el-select
                v-model="form.icon"
                filterable
                clearable
                placeholder="请选择 Element Plus 图标"
                style="width: 100%"
              >
                <template #prefix>
                  <el-icon v-if="isGlobalIcon(form.icon)"><component :is="form.icon" /></el-icon>
                </template>
                <el-option v-for="name in epIconNames" :key="name" :label="name" :value="name">
                  <span class="icon-option">
                    <el-icon :size="16"><component :is="name" /></el-icon>
                    <span>{{ name }}</span>
                  </span>
                </el-option>
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="显示顺序" prop="sort">
              <el-input v-model="form.sort" placeholder="请输入显示顺序" />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="状态" prop="status">
              <!-- 0 正常（前台可见）/ 1 停用（前台列表接口不再返回） -->
              <el-radio-group v-model="form.status">
                <el-radio value="0">正常</el-radio>
                <el-radio value="1">停用</el-radio>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="可见范围" prop="visibility">
              <!-- 2027-01-01 工具可见权限：0 公开（含未登录）/ 1 登录可见 / 2 指定用户（白名单，站长豁免） -->
              <el-radio-group v-model="form.visibility">
                <el-radio v-for="v in VISIBILITY_OPTIONS" :key="v.value" :value="v.value">{{ v.label }}</el-radio>
              </el-radio-group>
              <div v-if="form.visibility === '2'" class="visibility-hint">
                <span>只有站长与白名单里的账号能看到；保存后点右侧按钮选人。</span>
                <el-button
                  v-if="form.id != null"
                  link
                  type="primary"
                  icon="User"
                  data-testid="open-grant-btn"
                  @click="openGrantDialog(form)"
                >授权用户</el-button>
              </div>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" @click="submitForm">确 定</el-button>
          <el-button @click="cancel">取 消</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 可见白名单（按工具选人，2027-01-01 工具可见权限） -->
    <el-dialog
      v-model="grantOpen"
      :title="'授权用户 · ' + (grantTool.toolName || '')"
      width="680px"
      append-to-body
      destroy-on-close
    >
      <div class="grant-toolbar">
        <el-input
          v-model="grantKeyword"
          placeholder="搜索用户名 / 昵称"
          clearable
          style="width: 220px"
          data-testid="grant-search"
        />
        <div class="grant-expire">
          <span class="grant-expire-label">到期时间</span>
          <el-date-picker
            v-model="grantExpireAt"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            placeholder="不填 = 永久有效"
            clearable
            style="width: 200px"
          />
        </div>
      </div>
      <div class="grant-tip">
        勾选后保存 = 全量覆盖该工具的白名单；当前生效 {{ grantActiveCount }} 人，已过期 {{ grantExpiredCount }} 人（已过期的不勾选，保存后清除）。
      </div>
      <el-table
        v-loading="grantLoading"
        :data="filteredGrantCandidates"
        max-height="360"
        size="small"
        :tooltip-options="{ appendTo: 'body' }"
      >
        <el-table-column width="44" align="center">
          <template #header>
            <el-checkbox
              :model-value="allGrantVisibleChecked"
              :indeterminate="grantVisibleIndeterminate"
              @change="toggleAllGrantVisible"
            />
          </template>
          <template #default="scope">
            <el-checkbox
              :model-value="grantSelectedIds.includes(scope.row.id)"
              @change="(v) => toggleGrantUser(scope.row.id, v)"
            />
          </template>
        </el-table-column>
        <el-table-column label="ID" prop="id" width="56" align="center" />
        <el-table-column label="用户名" prop="username" min-width="110" show-overflow-tooltip />
        <el-table-column label="昵称" prop="nickname" min-width="110" show-overflow-tooltip />
        <el-table-column label="角色" width="90" align="center">
          <template #default="scope">
            <el-tag :type="scope.row.role === 'owner' ? 'warning' : 'info'" size="small" effect="plain">
              {{ scope.row.role === 'owner' ? '站长' : '普通用户' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100" align="center">
          <template #default="scope">
            <el-tag v-if="scope.row.banned" type="danger" size="small">已封禁</el-tag>
            <el-tag v-else :type="scope.row.status === 'approved' ? 'success' : 'info'" size="small">
              {{ scope.row.status === 'approved' ? '正常' : scope.row.status === 'pending' ? '待审核' : '未通过' }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <div class="dialog-footer">
          <el-button type="primary" :loading="grantSaving" data-testid="grant-save" @click="submitGrant">保存授权</el-button>
          <el-button @click="grantOpen = false">取 消</el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup name="Info">
import { listInfo, getInfo, delInfo, addInfo, updateInfo } from "@/api/qtool/info"
import { listToolGrants, saveToolGrants, listGrantUsers } from "@/api/qtool/grant"
import InfoViewDrawer from "./view"
import { resolveToolUrl } from "@/utils/qtool"
import * as ElementPlusIcons from "@element-plus/icons-vue"

/**
 * 图标选择器的候选值：Element Plus 全部图标名。
 * 若依在 main.js 里已用 app.use(elementIcons) 把同一批图标注册为全局组件，
 * 这里直接取包的命名集合（过滤掉非组件导出），按字母序排列便于搜索。
 */
const epIconNames = Object.keys(ElementPlusIcons)
  .filter(name => /^[A-Z]/.test(name))
  .sort()

const instance = getCurrentInstance()
const { proxy } = instance

/**
 * 图标名是否为已注册的全局组件。
 * 若依在 main.js 里执行 app.use(elementIcons)，把 @element-plus/icons-vue 里的全部图标
 * 以组件名（如 Document / EditPen / Key）注册到全局，所以可直接判断注册表里有没有同名组件。
 */
function isGlobalIcon(name) {
  if (!name) return false
  const components = instance?.appContext?.components || {}
  return Object.prototype.hasOwnProperty.call(components, name)
}

const infoList = ref([])
const open = ref(false)
const loading = ref(true)
const showSearch = ref(true)
const ids = ref([])
const single = ref(true)
const multiple = ref(true)
const total = ref(0)
const title = ref("")

/* P6.262：分类值域。后端 tool_info.category 存英文 key，站点按 key 分 chips。 */
const CATEGORY_OPTIONS = [
  { value: 'text', label: '文本' },
  { value: 'encode', label: '编码' },
  { value: 'generate', label: '生成' },
  { value: 'security', label: '安全' },
  { value: 'dev', label: '开发' },
  { value: 'media', label: '媒体' }
]
function categoryLabel(value) {
  const hit = CATEGORY_OPTIONS.find(c => c.value === value)
  return hit ? hit.label : value
}

/* 2027-01-01 工具可见权限：可见范围三档（与后端 ToolAccessService 口径一致） */
const VISIBILITY_OPTIONS = [
  { value: '0', label: '公开' },
  { value: '1', label: '登录可见' },
  { value: '2', label: '指定用户' }
]
function visibilityLabel(value) {
  const hit = VISIBILITY_OPTIONS.find(v => v.value === value)
  return hit ? hit.label : '公开'
}
function visibilityTagType(value) {
  if (value === '1') return 'primary'
  if (value === '2') return 'warning'
  return 'success'
}

const data = reactive({
  form: {},
  queryParams: {
    pageNum: 1,
    pageSize: 10,
    toolName: undefined,
    toolDesc: undefined,
    toolRoute: undefined,
    icon: undefined,
    category: undefined,
    sort: undefined,
    status: undefined,
  },
  rules: {
    toolName: [
      { required: true, message: "工具名称不能为空", trigger: "blur" }
    ],
    toolRoute: [
      { required: true, message: "前端访问路由不能为空", trigger: "blur" }
    ],
  }
})

const { queryParams, form, rules } = toRefs(data)

/** 查询工具信息列表 */
function getList() {
  loading.value = true
  listInfo(queryParams.value).then(response => {
    infoList.value = response.rows
    total.value = response.total
    loading.value = false
  })
}

/** 取消按钮 */
function cancel() {
  open.value = false
  reset()
}

/** 表单重置 */
function reset() {
  form.value = {
    id: null,
    toolName: null,
    toolDesc: null,
    toolRoute: null,
    icon: null,
    sort: null,
    // 新建默认「正常」，否则 status 为 null 时前台列表接口（where status='0'）查不到新工具
    status: '0',
    // 新建默认「公开」，与 DB 默认值一致（存量工具全部公开，零回归）
    visibility: '0',
    createTime: null,
    updateTime: null
  }
  queryParams.value.category = undefined
  proxy.resetForm("infoRef")
}

/** 搜索按钮操作 */
function handleQuery() {
  queryParams.value.pageNum = 1
  getList()
}

/** 重置按钮操作 */
function resetQuery() {
  queryParams.value.category = undefined
  proxy.resetForm("queryRef")
  handleQuery()
}

/** 多选框选中数据 */
function handleSelectionChange(selection) {
  ids.value = selection.map(item => item.id)
  single.value = selection.length != 1
  multiple.value = !selection.length
}

/** 新增按钮操作 */
function handleAdd() {
  reset()
  open.value = true
  title.value = "添加工具信息"
}

/** 修改按钮操作 */
function handleUpdate(row) {
  reset()
  const _id = row.id || ids.value
  getInfo(_id).then(response => {
    form.value = response.data
    open.value = true
    title.value = "修改工具信息"
  })
}

/** 提交按钮 */
function submitForm() {
  proxy.$refs["infoRef"].validate(valid => {
    if (valid) {
      if (form.value.id != null) {
        updateInfo(form.value).then(() => {
          proxy.$modal.msgSuccess("修改成功")
          open.value = false
          getList()
        })
      } else {
        addInfo(form.value).then(() => {
          proxy.$modal.msgSuccess("新增成功")
          open.value = false
          getList()
        })
      }
    }
  })
}

/** 删除按钮操作 */
function handleDelete(row) {
  const _ids = row.id || ids.value
  proxy.$modal.confirm('是否确认删除工具信息编号为"' + _ids + '"的数据项？').then(function() {
    return delInfo(_ids)
  }).then(() => {
    getList()
    proxy.$modal.msgSuccess("删除成功")
  }).catch(() => {})
}

/** 详情按钮操作 */
function handleViewData(row) {
  proxy.$refs["infoViewRef"].open(row.id)
}

/** 导出按钮操作 */
function handleExport() {
  proxy.download('api/qtool/info/export', {
    ...queryParams.value
  }, `info_${new Date().getTime()}.xlsx`)
}

/* ------------------------------------------------ 2027-01-01 工具可见白名单（按工具选人） */
const grantOpen = ref(false)
const grantTool = ref({})
const grantLoading = ref(false)
const grantSaving = ref(false)
const grantKeyword = ref('')
const grantCandidates = ref([])
const grantSelectedIds = ref([])
const grantExpireAt = ref(null)
const grantActiveCount = ref(0)
const grantExpiredCount = ref(0)

/* 搜索在前端过滤（候选用户最多 500 个，一次拉全）：避免「先搜一个人再保存」把搜索外已勾的人静默清掉 */
const filteredGrantCandidates = computed(() => {
  const kw = grantKeyword.value.trim().toLowerCase()
  if (!kw) return grantCandidates.value
  return grantCandidates.value.filter(u =>
    String(u.username || '').toLowerCase().includes(kw) || String(u.nickname || '').toLowerCase().includes(kw)
  )
})
const allGrantVisibleChecked = computed(() => {
  const list = filteredGrantCandidates.value
  return list.length > 0 && list.every(u => grantSelectedIds.value.includes(u.id))
})
const grantVisibleIndeterminate = computed(() => {
  const list = filteredGrantCandidates.value
  const checked = list.filter(u => grantSelectedIds.value.includes(u.id)).length
  return checked > 0 && checked < list.length
})

/** 打开授权弹窗：拉候选用户 + 该工具当前白名单，预勾选「生效中」的人并回显统一到期时间 */
async function openGrantDialog(tool) {
  if (!tool || tool.id == null) return
  grantTool.value = { id: tool.id, toolName: tool.toolName }
  grantKeyword.value = ''
  grantCandidates.value = []
  grantSelectedIds.value = []
  grantExpireAt.value = null
  grantActiveCount.value = 0
  grantExpiredCount.value = 0
  grantOpen.value = true
  grantLoading.value = true
  try {
    const [usersRes, grantsRes] = await Promise.all([
      listGrantUsers(),
      listToolGrants(tool.id)
    ])
    const users = Array.isArray(usersRes.data) ? usersRes.data : []
    const grants = Array.isArray(grantsRes.data) ? grantsRes.data : []
    const active = grants.filter(g => !g.expired)
    grantCandidates.value = users
    grantSelectedIds.value = active.map(g => g.userId)
    grantActiveCount.value = active.length
    grantExpiredCount.value = grants.length - active.length
    // 原有生效授权全部同一非空到期时间 → 回显；否则留空按永久处理
    const expires = new Set(active.map(g => g.expireAt || ''))
    grantExpireAt.value = active.length > 0 && expires.size === 1 ? (active[0].expireAt || null) : null
  } catch (e) {
    proxy.$modal.msgError('加载授权名单失败：' + ((e && e.message) || '请求失败'))
  } finally {
    grantLoading.value = false
  }
}

function toggleGrantUser(userId, checked) {
  if (checked) {
    if (!grantSelectedIds.value.includes(userId)) grantSelectedIds.value = [...grantSelectedIds.value, userId]
  } else {
    grantSelectedIds.value = grantSelectedIds.value.filter(id => id !== userId)
  }
}

function toggleAllGrantVisible(checked) {
  const ids = filteredGrantCandidates.value.map(u => u.id)
  if (checked) {
    grantSelectedIds.value = Array.from(new Set([...grantSelectedIds.value, ...ids]))
  } else {
    grantSelectedIds.value = grantSelectedIds.value.filter(id => !ids.includes(id))
  }
}

async function submitGrant() {
  if (!grantTool.value.id) return
  grantSaving.value = true
  try {
    const res = await saveToolGrants({
      toolId: grantTool.value.id,
      userIds: grantSelectedIds.value,
      expireAt: grantExpireAt.value || null
    })
    const saved = res && res.data != null ? res.data : grantSelectedIds.value.length
    proxy.$modal.msgSuccess('保存成功，当前授权 ' + saved + ' 人')
    grantOpen.value = false
  } catch (e) {
    proxy.$modal.msgError('保存失败：' + ((e && e.message) || '请求失败'))
  } finally {
    grantSaving.value = false
  }
}

getList()
</script>

<style scoped>
/* 图标列：图标与名称同一行展示，名称过长时省略 */
.tool-icon-cell {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
}
.tool-icon-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 图标选择器的下拉项：图标 + 名称 */
.icon-option {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* 访问次数为 0 时弱化显示 */
.visit-zero {
  color: var(--el-text-color-placeholder);
}
/* 可见范围=指定用户时的提示行（文案 + 授权用户按钮） */
.visibility-hint {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  width: 100%;
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
/* 授权弹窗：搜索框 + 到期时间同一行；提示条弱化 */
.grant-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 8px;
}
.grant-expire {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.grant-expire-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
}
.grant-tip {
  margin-bottom: 8px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
</style>
