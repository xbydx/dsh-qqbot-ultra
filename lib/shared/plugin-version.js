/**
 * 插件版本常量（v0.12.3）。
 *
 * 宿主侧（config.get / bots.configGet 的 `pluginVersion` 字段）用它在响应里
 * 上报正在运行的宿主插件版本；设置页（lib/client.js 的 PLUGIN_VERSION）把
 * 自己这份客户端版本与宿主上报值比对：不一致说明升级文件只更新了磁盘、
 * 宿主进程还在跑旧版插件（例如 0.9.5），设置页会直接提示用户彻底退出并
 * 重启 DeepSeek Harness，而不是让新功能报一个看不懂的 404。
 *
 * 发版时需同步修改：package.json 的 version、lib/client.js 的 PLUGIN_VERSION。
 */
export const PLUGIN_VERSION = '0.31.0'