/**
 * The sample question behind 「试练 1 道示例题」: a first account can walk the real practice loop
 * (try an answer → see the key points → rate yourself → see when it would come back) before it
 * has any questions of its own. It lives in code, not in the database, so trying it never adds to
 * the library, the schedule or today's goal.
 */
export const SAMPLE_QUESTION = {
  topic: "示例 · 计算机网络",
  prompt: "浏览器地址栏输入一个网址并回车后，到页面显示出来，中间大致发生了什么？",
  keyPointsMd: [
    "1. **DNS 解析**：把域名解析成 IP（浏览器缓存 → 系统 → 递归解析）。",
    "2. **建立连接**：TCP 三次握手；HTTPS 还要 TLS 握手、校验证书。",
    "3. **发送请求、接收响应**：HTTP 请求 → 服务器处理 → 返回状态码和内容。",
    "4. **渲染页面**：解析 HTML 构建 DOM，加载 CSS / JS，布局并绘制。",
  ].join("\n"),
  answerMd: [
    "面试时按「网络 → 服务器 → 浏览器」的顺序讲清主线，再挑一两处深入，比如：",
    "",
    "- DNS 的多级缓存，以及为什么第一次访问更慢；",
    "- HTTPS 握手里证书校验和密钥协商各做了什么；",
    "- 浏览器渲染中，CSS 会阻塞渲染、普通 `<script>` 会阻塞解析，所以脚本常放在页面底部或加 `defer`。",
  ].join("\n"),
  pitfallsMd: "只背步骤名称容易被追问卡住：每一步最好能说出「为什么需要它」。",
} as const;
