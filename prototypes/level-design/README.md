# 关卡设计工具箱

离线编辑器来自 [LevelDesignToolkits v1.3](https://github.com/haom1ng7/LevelDesignToolkits/tree/a098367065bddc76f2bd5ba90e0af9dfdfcbe28e)。`index.html` 保留上游分发文件和内嵌许可，增加对 `cloud.js` 的引用，并允许同源脚本和 API 请求。

更新上游时，取该版本的 `dist/index.html`，在 `</body>` 前加入 `<script defer src="/level-design/cloud.js"></script>`。在 CSP 的 `script-src` 添加 `self`，并将 `connect-src` 改为 `self`。检查 `window.SpatialEditor` 的工程读写接口，验证登录后新建、保存、重新打开和并发冲突。云端项目保存在 DesignBoard 数据卷的 `level-design/` 目录。
