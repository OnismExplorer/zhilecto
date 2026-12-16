# HTTP 缓存

浏览器先判断强缓存是否有效，失效后再带上校验信息与服务器协商，未变化时返回 304。

## 强缓存

- `Cache-Control: max-age=31536000, immutable`：适合带内容哈希的静态资源。
- `Expires` 是 HTTP/1.0 的绝对时间，受客户端时钟影响，优先级低于 `max-age`。

## 协商缓存

| 机制 | 请求头 | 响应头 |
| --- | --- | --- |
| 内容指纹 | `If-None-Match` | `ETag` |
| 修改时间 | `If-Modified-Since` | `Last-Modified` |

`ETag` 更精确；`Last-Modified` 只精确到秒，且文件内容不变但修改时间变化时会误判。

## 易错点

- `no-cache` 不是“不缓存”，而是“每次使用前都要协商”；`no-store` 才是完全不缓存。
- 刷新（F5）会跳过强缓存走协商，强制刷新会跳过全部缓存。
