# 运营与 BUG 证据入口

更新日期：2026-11-30。负责人：待组长分配。

## 当前任务

| Issue | 工作 | 当前状态 |
| --- | --- | --- |
| [#41](https://github.com/tozeroz/TimeMap/issues/41) | 运营起点、上线与版本证据 | 待执行 |
| [#42](https://github.com/tozeroz/TimeMap/issues/42) | 至少 21 名真实用户的有效使用证据 | 待执行 |
| [#43](https://github.com/tozeroz/TimeMap/issues/43) | 反馈分流、测试与文档闭环 | 待执行 |
| [#44](https://github.com/tozeroz/TimeMap/issues/44) | 消息分类返回循环 | 历史修复，待补证 |
| [#45](https://github.com/tozeroz/TimeMap/issues/45) | 消息加载与未读红点 | 历史修复，待补证 |
| [#46](https://github.com/tozeroz/TimeMap/issues/46) | 旧帖子头像不同步 | 历史修复，待补证 |
| [#47](https://github.com/tozeroz/TimeMap/issues/47) | 他人主页匿名帖子过滤 | 实现提交及部署状态待核实 |

此表为创建时快照，后续进度以 Issue 为准。历史补录不自动计入当前运营阶段。

## 日常流程

1. 组长分配每条 Issue 的主负责人、验证人和截止时间。
2. 新建问题时选择 BUG 模板，填写来源与发现阶段；功能建议另建普通 Issue。
3. 先在隔离环境复现并保留失败结果，再修复；已有修复在隔离的历史版本补复现，不回退生产环境。
4. 使用下述命令生成调试记录草稿，填写真实排查过程与测试结果。
5. 分支建议 `fix/<issue编号>-<简短说明>`；提交如 `test: reproduce inbox loop (#44)`、`fix: correct inbox back navigation (#44)`、`docs: record investigation (#44)`。
6. PR 关联 Issue、用例与文档。证据或上线验证未完成时用 `Refs #44`，避免合并时提前自动关闭。
7. 另一成员完成回归及上线验证，补上发布版本再关闭 Issue。

## 生成调试记录

需要已安装并登录 GitHub CLI（`gh`），有仓库读取权限。仓库根目录执行：

```powershell
node tools/operations/new-bug-record.mjs 44
```

脚本只读取指定仓库 Issue，生成 `bugs/BUG-44.md` 草稿；重复执行拒绝覆盖。模板不会替你填写测试成功、用户人数或历史 DEBUG 过程。也可手动复制 [调试模板](bug-record-template.md)。

## 用户与发布证据

人数台账字段：匿名用户编号、首次使用时间、完成的核心任务、证据位置、反馈编号（可空）。分别统计注册数、有效使用人数和反馈人数，排除测试账号及重复参与者。

发布记录字段：北京时间、访问地址、前后端 commit/版本、迁移、验证人、核心流程验证结果与证据链接。

长期脱敏证据随报告保存在本目录下；联系方式、令牌、原始敏感日志保存在受限位置。模拟 API 测试不能证明真实用户使用。详情见 #41—#43。

## 提交说明

本批新增模板、脚本和文档需要提交并推送后，GitHub 网页才会显示新建 Issue 的模板与 PR 模板。不要夹带其他成员尚未完成的业务代码修改。
