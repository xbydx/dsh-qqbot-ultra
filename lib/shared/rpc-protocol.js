/**
 * 端内 RPC 协议 —— 宿主 Connection 通道上的共享契约。
 *
 * 浏览器可写面不再注册裸 webServer 路由，而是挂宿主 `/api` 共享通道
 * （ctx.connection.fetch）：来源围栏（Host/Origin trust）与浏览器认证由
 * 宿主在 handler 之前施加，插件只做授权后的业务校验。
 *
 * 通道模型：一个端点 = 一条 connection fetch 路由（POST + 信封协议），
 * 端点内以 method 字段分发。本模块必须保持纯常量（零 node 依赖）：
 * 客户端 bundle 会内联。
 */
/** 共享 Fetch 通道（宿主 connection 固定值） */
export const RPC_CHANNEL = '/api';
/** 凭证生命周期端点（fetch 路由 path = `/api/dsh-qqbot/bind`） */
export const BIND_RPC_ENDPOINT = 'dsh-qqbot/bind';
/** 配置页数据端点（fetch 路由 path = `/api/dsh-qqbot/config`） */
export const CONFIG_RPC_ENDPOINT = 'dsh-qqbot/config';
/** 访问控制端点（fetch 路由 path = `/api/dsh-qqbot/account`） */
export const ACCOUNT_RPC_ENDPOINT = 'dsh-qqbot/account';
/** 绑定端点的方法名（仅凭证生命周期） */
export const BIND_METHODS = {
    state: 'bind.state',
    refresh: 'bind.refresh',
    manual: 'bind.manual',
    unbind: 'bind.unbind',
};
/** 配置端点的方法名（配置读写 + 配置页候选数据） */
export const CONFIG_METHODS = {
    configGet: 'config.get',
    configSet: 'config.set',
    commands: 'commands.list',
    modelOptions: 'model.options',
    modelCatalog: 'model.catalog',
};
/** 账号端点的方法名（仅访问控制：配对码与名单） */
export const ACCOUNT_METHODS = {
    pairStatus: 'pair.status',
    pairIssue: 'pair.issue',
    pairEnd: 'pair.end',
    pairManual: 'pair.manual',
    pairRename: 'pair.rename',
    pairRevoke: 'pair.revoke',
};
/** 多机器人管理端点（fetch 路由 path = `/api/dsh-qqbot/manager`） */
export const MANAGER_RPC_ENDPOINT = 'dsh-qqbot/manager';
/** 自定义表情包设置页端点（fetch 路由 path = `/api/dsh-qqbot/sticker`） */
export const STICKER_RPC_ENDPOINT = 'dsh-qqbot/sticker';
/** 自定义表情包端点方法名（设置页上传 / 列表） */
export const STICKER_METHODS = {
    list: 'sticker.list',
    add: 'sticker.add',
};
/** 运行诊断端点（fetch 路由 path = `/api/dsh-qqbot/diag`，v0.15.0） */
export const DIAG_RPC_ENDPOINT = 'dsh-qqbot/diag';
export const DIAG_METHODS = { check: 'diag.check', export: 'diag.export' };
/** 定时任务面板端点（v0.16.0：提醒 + 订阅的查看/暂停/删除） */
export const JOBS_RPC_ENDPOINT = 'dsh-qqbot/jobs';
export const JOBS_METHODS = { list: 'jobs.list', pause: 'jobs.pause', remove: 'jobs.remove', runNow: 'jobs.runNow', history: 'jobs.history' };
/** 用量费用面板端点（v0.18.0：按机器人统计 Token 与估算费用） */
export const USAGE_RPC_ENDPOINT = 'dsh-qqbot/usage';
export const USAGE_METHODS = { summary: 'usage.summary', turns: 'usage.turns', clear: 'usage.clear' };
/** 「什么与什么」插件模块端点（v0.52.0：按机器人沙箱安装/管理扩展插件） */
export const PLUGIN_HUB_RPC_ENDPOINT = 'dsh-qqbot/plugin-hub';
export const PLUGIN_HUB_METHODS = { list: 'pluginhub.list', install: 'pluginhub.install', uninstall: 'pluginhub.uninstall', toggle: 'pluginhub.toggle', logs: 'pluginhub.logs', clearLogs: 'pluginhub.clearLogs', update: 'pluginhub.update' };
/** 知识库文件管理与网盘接入端点（v0.19.0） */
export const KNOWLEDGE_RPC_ENDPOINT = 'dsh-qqbot/knowledge';
export const KNOWLEDGE_METHODS = {
    list: 'knowledge.list',
    tree: 'knowledge.tree',
    prefs: 'knowledge.prefs',
    mkdir: 'knowledge.mkdir',
    upload: 'knowledge.upload',
    delete: 'knowledge.delete',
    parse: 'knowledge.parse',
    organize: 'knowledge.organize',
    drivesList: 'drives.list',
    drivesSave: 'drives.save',
    drivesRemove: 'drives.remove',
    drivesTest: 'drives.test',
    drivesBrowse: 'drives.browse',
    drivesImport: 'drives.import',
    drivesCmcloudAuth: 'drives.cmcloudAuth',
    drivesQuarkAuth: 'drives.quarkAuth',
    storageDriveStatus: 'drives.storageSkillStatus',
    storageDriveSelectLocal: 'drives.storageSkillSelectLocal',
    storageDriveStartJob: 'drives.storageSkillStartJob',
    storageDriveJob: 'drives.storageSkillJob',
    storageDriveCancelJob: 'drives.storageSkillCancelJob',
    drivesSearch: 'drives.search',
    drivesSend: 'drives.send',
    drivesDownload: 'drives.download',
    drivesUpload: 'drives.upload',
};
/** 诊断与修复端点（v0.17.0：目录 / 诊断 / 修复 / 修复模型 / 导出详细报告） */
export const REPAIR_RPC_ENDPOINT = 'dsh-qqbot/repair';
export const REPAIR_METHODS = {
    catalog: 'repair.catalog',
    diagnose: 'repair.diagnose',
    fixOne: 'repair.fixOne',
    fix: 'repair.fix',
    model: 'repair.model',
    export: 'repair.export',
};
/** 记忆管理端点（fetch 路由 path = `/api/dsh-qqbot/memory`，v0.15.0） */
export const MEMORY_RPC_ENDPOINT = 'dsh-qqbot/memory';
export const MEMORY_METHODS = { list: 'memory.list', update: 'memory.update', remove: 'memory.remove' };
/** 语音合成设置页端点（fetch 路由 path = `/api/dsh-qqbot/tts`，v0.10.0） */
export const TTS_RPC_ENDPOINT = 'dsh-qqbot/tts';
/** 语音合成端点方法名（引擎列表 / 音色查询 / 试听） */
export const TTS_METHODS = {
    providers: 'tts.providers',
    voices: 'tts.voices',
    preview: 'tts.preview',
};
/** 多机器人管理方法名（机器人列表 / 增删 / 选择 / 配置读写） */
export const MANAGER_METHODS = {
    list: 'bots.list',
    add: 'bots.add',
    remove: 'bots.remove',
    select: 'bots.select',
    rename: 'bots.rename',
    configGet: 'bots.configGet',
    configSet: 'bots.configSet',
    backupExport: 'backup.export',
    backupImport: 'backup.import',
};
/** 错误码（客户端按 code 区分冲突/重载/传输失败等语义） */
export const RPC_ERROR_CODES = {
    /** 配置保存与他人写入冲突（旧 HTTP 409） */
    configConflict: 'config/conflict',
    /** 配置草稿所属账号已变化，禁止跨账号写入。 */
    accountChanged: 'config/account-changed',
    /** 插件正在重载，动作未生效（旧 HTTP 503） */
    pluginReloading: 'plugin/reloading',
    /** 传输层 404：端点未注册（插件未启用/已卸载） */
    routeMissing: 'transport/404',
    /** 未知方法名（客户端 bug，非用户可见状态） */
    unknownMethod: 'qqbot/unknown-method',
};
//# sourceMappingURL=rpc-protocol.js.map

/** 「格式转换与解码」设置页 RPC 端点（在线工作台 / 图片工具箱 / 历史清理 / 投递箱 / 查重，全部本地运行） */
export const MODS_RPC_ENDPOINT = 'dsh-qqbot/mods';
export const DECODER_RPC_ENDPOINT = 'dsh-qqbot/decoder';
export const DECODER_METHODS = {
    formats: 'decoder.formats', convertText: 'decoder.convertText', convertFile: 'decoder.convertFile',
    convertBatch: 'decoder.convertBatch', imageTool: 'decoder.imageTool', history: 'decoder.history',
    historyClear: 'decoder.historyClear', cleanup: 'decoder.cleanup', openDir: 'decoder.openDir', dedupe: 'decoder.dedupe',
};
