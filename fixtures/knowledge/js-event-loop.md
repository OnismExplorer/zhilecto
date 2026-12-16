# JavaScript 事件循环

JavaScript 单线程执行，通过事件循环在执行栈清空后依次处理微任务和宏任务，实现非阻塞的异步。

## 执行顺序

1. 执行同步代码（整体脚本本身是一个宏任务）
2. 清空微任务队列：`Promise.then`、`queueMicrotask`、`MutationObserver`
3. 浏览器可能进行渲染
4. 取下一个宏任务：`setTimeout`、`setInterval`、I/O、UI 事件

```js
setTimeout(() => console.log("timeout"));
Promise.resolve().then(() => console.log("micro"));
console.log("sync");
// sync → micro → timeout
```

## 易错点

- 微任务中不断产生新的微任务，会阻塞渲染与宏任务。
- `await` 之后的代码相当于放进了微任务。
