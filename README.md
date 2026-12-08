# 改造航路

poi 的舰娘改造状态筛选与改二进度名片插件。目标宿主为 poi 11.1.0，使用宿主的 React、Redux 和舰娘图片接口。

## 功能

- 改造清单逐艘列出持有舰娘，重复船不合并。可按未最终改造、等级已达标、尚需练级、已最终改造、循环形态筛选。
- 搜索舰名、读音、持有编号；按舰种、锁定状态筛选；按等级、下次改造距离等排序。
- 每行可点击“忽略”，保留故意不改造的船。普通清单和上方数量会排除这些船，可在“已忽略”中取消。名单按提督、持有编号保存，重启后仍保留，同名的其他船不受影响；改二名片不受影响。
- 默认适配右侧小面板：紧凑统计、下拉筛选和逐艘两行布局；按插件自身宽度切换，窄面板不会受主窗口大小影响。判定说明默认折叠，长舰名可以换行。
- 点击右上角“打开大窗”，复用 poi 的独立窗口，宽度充足时显示完整表格；“返回侧栏”关闭大窗并回到原清单。重复打开只聚焦现有窗口，忽略设置在两边实时同步。也支持在 poi 的插件设置中启用原生独立窗口模式。
- “改二进度”按舰种列出舰娘姓名与完成状态，可搜索、筛选已改二／未改二；这个页面完全不加载头像。
- “生成名片”独立为横向六边形图册，展示已实装通常意义改二的全部舰娘系列。每位舰娘只占一格：当前持有的任何一艘已达到改二或更高形态，就点亮该格。
- 名片固定使用经典家具排版，参考 [sanya.moe 的 Kancolle Badge Generator](https://www.sanya.moe/kcbadge/index.php)：家具分层背景、提督头像框、白字黑描边、尖顶六边形和底部进度条。支持署名、本地背景图片和高清 PNG 导出。
- 家具目录包含 306 项，涵盖地板、墙纸、桌椅、墙面装饰、陈设、窗户及窗外景色，所有设置直接展开。可从已持有舰娘选择头像，也可上传本地头像；游戏长条图片按左侧脸部区域裁切。服务器输入框以 poi 服务器名称作为灰字默认值，留空时名片使用自动读取的名称。

## 判定规则

清单在下一形态下方显示这一步所需的物品，数量为“持有/需要”，足够为绿色，不足为红色；不显示燃料、弹药、钢材、铝。库存来自 poi 的 `info.useitems`、`info.resources`、`info.equips`，随宿主数据更新。库存未读取时显示问号，不误报不足。消耗装备仅计未锁定、未装备且达到所需改修星级的装备。

外层的“下一形态无需额外物品”仅表示下一步。最终合计与下一步不同时，在“详情”内展示“至最终改造物品总和”，将剩余各阶段的同种物品需求累加，库存只比较一次。循环形态按现有最终改造规则，只计算进入循环前的必要改造，不累计可选切换。后续数据不完整时保留已知合计并标记待补充。

物品需求优先读取 poi 的 `const.$shipUpgrades`（游戏 `api_mst_shipupgrade`）：图纸、详报、弹射器、航空兵装、新型兵装、海外舰技术及高压缶使用游戏实际提供的字段。新型炮熕兵装资材、工厂资源、开发资材等缺项由舰娘百科“模块:舰娘数据”补充。`api_arms_mat_count` 对应新型兵装资材，不是炮熕资材。

插件加载时立即显示本地缓存或内置数据，同时后台检查 Wiki 修订号；有变化才下载正文。收到包含未覆盖改造的新游戏主数据时，会额外尝试更新一次，同一批缺项在本次加载期间不会反复请求。下载沿用 poi 网络代理；Lua 正文只作为数据解析，绝不执行，解析在 Node 工作线程进行。更新后界面自动刷新，不需要重新安装插件。

缓存保存在 `%APPDATA%/poi/plugin-data/poi-plugin-remodel-progress/materials-v1.json`，异步写入并用临时文件替换，不写 poi 全局配置。断网、解析失败时保留上次成功数据；没有缓存时使用内置快照。内置基线由 [mykanade/poi-plugin-road-to-remodel](https://github.com/mykanade/poi-plugin-road-to-remodel) 的 2026-12-01 `remodelwiki.json` 提取，含少量英文百科补录；MIT 授权保存在 `src/data/LICENSE-mykanade.txt`。

Wiki 原始接口为 `https://zh.kcwiki.cn/api.php?action=query&titles=模块:舰娘数据&prop=revisions&rvprop=ids|timestamp|content&format=json&formatversion=2`。需求按改造前后形态 ID 精确匹配。Wiki 尚未收录时仍展示游戏已知需求，并提示其余需求待补充；新类型物品或无法识别的语法不会被当成“无需物品”。未知材料显示原文，不误标绿色。

**清单的可改造只看等级**，不考虑图纸、战斗详报、资源或其他材料。普通舰娘无后续形态即为最终改造；循环改造必须已进入循环，等级达到整个循环内最高切换等级即算最终改造。例如最高要求90级，则90级完成。已完成循环的可选切换不出现在“等级已达标”中。

**名片只看是否已改二**，与清单的最终改造独立。时雨改二即点亮，无需继续改三；Saratoga Mk.II 即点亮，无需达到全循环最高等级。未持有与持有但尚未改二均灰显。只实装一改的舰娘不显示、不计入分母，呂500、日进甲等特殊终点不会因改造次数多而自动加入。

名片以当前持有形态为准，不记录已解体舰娘的历史达成情况。

## 安装与使用

1. 在 poi 的插件设置中输入 `poi-plugin-remodel-progress` 安装，并可通过 poi 检查后续更新。离线安装可将发布包解压到 `%APPDATA%/poi/plugins-extra/node_modules/poi-plugin-remodel-progress/`，确保该目录内直接存在 `package.json` 和 `index.js`。也可以使用 poi 的本地插件安装功能安装 `.tgz`。
2. 在 poi 中重新扫描／加载插件，必要时重启 poi。在插件列表启用“改造航路”。默认以内嵌侧栏打开，需要更多空间时点击“打开大窗”。
3. 登录游戏并回到母港，打开插件。若开启插件时没有主数据，请刷新游戏。
4. 在“改二进度”中直接查看完成情况；需要图片时切换“生成名片”，调整家具或背景，点击“导出高清 PNG”。

开发目录中的 `node_modules` 只用于测试。**不要把它复制到 poi 的安装目录**，否则会引入另一份 React。发布包不包含这些开发依赖。

## 图片与数据

主数据和持有舰娘来自 poi 的实时 Redux store。头像优先使用 poi 缓存；没有缓存时读取 [KC3Kai 的公开舰娘头像](https://github.com/KC3Kai/KC3Kai/tree/master/src/assets/img/ships)，再回退到当前游戏服务器（沿用 poi 的代理）。新形态的公开头像暂缺时，可回退为同一舰娘初始形态的头像。外部图片请求只包含公开的舰娘形态ID，不上传舰队、昵称或其他个人数据。图片在本机转为内嵌 PNG，避免跨域图片导致导出失败。

公开头像和游戏图片均使用 poi 网络接口，沿用其代理。头像首次只在打开“生成名片”时加载，最多八个并发，预览分批补齐。成功图片按形态 ID 和图片版本保存到 `%APPDATA%/poi/plugin-data/poi-plugin-remodel-progress/portraits/`，重启也能复用；正式头像随游戏图片版本变化更新，临时替代头像一天后重新尝试。内存同时复用请求及已解码图片，切换标签不会重新下载；仅舰队等级或完成状态变化也不重新加载头像。选择的本地背景只在当前页面会话中使用，不上传。

经典家具的全部 313 张素材随包提供，使用保留透明通道的无损 WebP，家具选择与渲染完全读取本地文件，不请求个人网站，也不另写一份家具缓存。原 PNG 合计 40,775,604 字节，转换后为 26,407,186 字节；转换时逐张验证 RGBA 像素一致。窗口与窗外景色按原站类型配对。家具设置、背景及头像选择在当前名片页面会话中保留；本地上传的头像和背景不发送到任何网站。素材来源与版权说明见 `src/assets/classic/NOTICE.txt`。经典布局在舰娘增多时自动增加画布高度，不沿用原站旧的固定舰娘名单。

图片暂时无法获取时显示舰名占位，提供重试，仍可导出。第三方头像素材不随插件发布。

日本舰娘根据主数据中的明确“改二／改三／改四”形态识别，外舰同等形态在 `src/core.js` 的 `FOREIGN_KAI_NI` 按形态ID维护，覆盖 Верный、zwei、due、Mk.II、andra、Deux、два 等。不会用改造次数或排序数字猜测改二。游戏新增外舰同等形态时，需要更新该集合；未知的外文改造名不会被自动纳入。

依赖的宿主内部接口：`state.info.ships`、`state.info.basic`、`state.info.server.ip`、`state.const.$ships`、`state.const.$shipTypes`、`state.const.$graphs`、`views/utils/ship-img.getShipImgPath`、`@electron/remote.net`。大窗复用 `views/components/tab-area/plugin-window-wrapper.PluginWindowWrap` 和 `views/components/etc/window-env.WindowEnv`。升级 poi 后应复核这些接口；宿主若不再提供该窗口组件，则隐藏大窗按钮，仍可使用小面板。

## 开发和验证

```powershell
npm ci --ignore-scripts
npm run check
npm test
node scripts/materials-check.js
node scripts/collection-check.js
node scripts/material-source-live-check.js
node scripts/browser-check.js
node scripts/layout-check.js
npm pack --dry-run
npm pack --pack-destination artifacts
```

家具素材需要重新生成时，先准备 `Nya-chan/k2badge` 的原始 `furniture` 目录，然后执行 `python scripts/build-furniture.py <原始家具目录>`。转换使用 Pillow（支持 WebP），不会执行下载的网页脚本；运行插件不依赖 Python 或 Pillow。

浏览器检查使用本机 Chrome，覆盖页面交互、筛选、90级循环边界、图片解码、PNG下载和380px布局。布局检查模拟1800px主窗口中的700／560／420／320px侧栏，检查首屏船数、长舰名重叠、独立窗口开关和跨窗口忽略同步。`npm run preview` 提供仅本机可访问的演示页面，舰队和头像均为演示数据。若本机存在图鉴主数据缓存，会用其生成舰娘名单，但不会读取真实玩家舰队。

MIT 许可证。游戏图片版权归各自权利人。

经典家具名片支持镇守府、新绿、春色、巧克力、睦月、卯月、海滨茶屋七套预设，选择后仍可逐件调整。头像默认使用当前等级最高的舰娘；服务器名称自动读取 poi 的 `state.info.server.name`，也可手动修改。
