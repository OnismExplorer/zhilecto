/**
 * Words that mean the same thing in search: a built-in table of common computing terms in Chinese
 * and English, plus each account's own (设置 → 学习设置 → 搜索同义词). Pure; shared by server and browser.
 *
 * In the table "~" marks a word that is understood when typed but never searched for on its own,
 * because it is too general ("process" would match half the library). Abbreviations of up to three
 * letters are treated the same way without a mark: matching is by substring, and "os" is in "position".
 */
const TABLE = `
事件循环, event loop
宏任务, macrotask
微任务, microtask
闭包, closure
原型链, prototype chain
作用域, ~scope
变量提升, hoisting
防抖, debounce
节流, throttle
柯里化, currying
深拷贝, deep copy, deep clone
浅拷贝, shallow copy, shallow clone
垃圾回收, garbage collection, GC
内存泄漏, 内存泄露, memory leak
异步, async, asynchronous
回调函数, callback
箭头函数, arrow function
生成器, ~generator
迭代器, iterator
事件委托, 事件代理, event delegation
事件冒泡, event bubbling
虚拟 DOM, 虚拟DOM, virtual dom, vdom
服务端渲染, server side rendering, server-side rendering, SSR
客户端渲染, client side rendering, client-side rendering, CSR
水合, hydration
代码分割, code splitting
懒加载, 延迟加载, lazy loading, lazy load
摇树优化, tree shaking
热更新, 热替换, hot module replacement, HMR
重排, 回流, reflow
重绘, repaint
盒模型, 盒子模型, box model
响应式布局, responsive layout, responsive design
跨域, 跨源, cross-origin, CORS
同源策略, same-origin policy, same origin policy
跨站脚本, 跨站脚本攻击, cross-site scripting, XSS
跨站请求伪造, cross-site request forgery, CSRF
SQL 注入, SQL注入, sql injection
内容分发网络, content delivery network, CDN
域名解析, 域名系统, domain name system, DNS
三次握手, three-way handshake, 3-way handshake
四次挥手, four-way handshake, 4-way handshake
拥塞控制, congestion control
流量控制, flow control
滑动窗口, sliding window
长连接, keep-alive, persistent connection
强缓存, ~cache-control
协商缓存, conditional request
缓存, cache, caching
负载均衡, load balancing, load balancer
反向代理, reverse proxy
网关, gateway
状态码, status code
幂等, idempotent, idempotency
无状态, stateless
身份认证, 认证, authentication
授权, authorization
单点登录, single sign-on, SSO
对称加密, symmetric encryption
非对称加密, asymmetric encryption
数字证书, digital certificate
哈希, 散列, hash, hashing
哈希表, 散列表, hash table, hash map, hashmap
链表, linked list
二叉树, binary tree
二叉搜索树, 二叉查找树, binary search tree, BST
红黑树, red-black tree
堆排序, heap sort, heapsort
快速排序, 快排, quick sort, quicksort
归并排序, merge sort, mergesort
二分查找, 二分搜索, binary search
动态规划, dynamic programming
贪心, greedy
回溯, backtracking
递归, recursion, recursive
深度优先, depth-first, depth first, DFS
广度优先, breadth-first, breadth first, BFS
双指针, two pointers
时间复杂度, time complexity
空间复杂度, space complexity
优先队列, priority queue
操作系统, operating system, OS
进程, ~process
线程, ~thread
协程, coroutine
线程池, thread pool
死锁, deadlock
互斥锁, mutex
信号量, semaphore
自旋锁, spinlock, spin lock
乐观锁, optimistic lock, optimistic locking
悲观锁, pessimistic lock, pessimistic locking
分布式锁, distributed lock
上下文切换, context switch
虚拟内存, virtual memory
缺页中断, page fault
进程间通信, inter-process communication, IPC
并发, concurrency, concurrent
并行, parallelism
索引, ~index
聚簇索引, 聚集索引, clustered index
覆盖索引, covering index
最左前缀, leftmost prefix
慢查询, slow query
事务, ~transaction
隔离级别, isolation level
脏读, dirty read
幻读, phantom read
不可重复读, non-repeatable read
多版本并发控制, multiversion concurrency control, multi-version concurrency control, MVCC
主从复制, replication
分库分表, 分片, sharding
范式, normalization
外键, foreign key
主键, primary key
缓存穿透, cache penetration
缓存击穿, cache breakdown
缓存雪崩, cache avalanche
消息队列, message queue, MQ
微服务, microservice, microservices
熔断, circuit breaker
限流, rate limiting, rate limiter
降级, degradation
一致性哈希, consistent hashing
最终一致性, eventual consistency
分布式事务, distributed transaction
服务发现, service discovery
依赖注入, dependency injection, DI
控制反转, inversion of control, IOC
面向对象, object-oriented, object oriented, OOP
多态, polymorphism
继承, inheritance
封装, encapsulation
设计模式, design pattern
单例, singleton
工厂模式, factory pattern
观察者模式, observer pattern
发布订阅, publish-subscribe, pub/sub, pubsub
中间件, middleware
单元测试, unit test, unit testing
持续集成, continuous integration, CI
容器化, containerization
版本控制, version control
机器学习, machine learning, ML
深度学习, deep learning
神经网络, neural network
过拟合, overfitting
欠拟合, underfitting
梯度下降, gradient descent
反向传播, backpropagation
注意力机制, attention mechanism
大语言模型, 大模型, large language model, LLM
检索增强生成, retrieval-augmented generation, retrieval augmented generation, RAG
`;

/** Bounds of an account's own table. */
export const SYNONYM_LIMITS = { groups: 100, words: 8, word: 40 } as const;

const LATIN = /^[\x20-\x7e]+$/;
/** How a word is compared: lower case, with spaces, hyphens and underscores alike. */
export const synonymKey = (word: string) => word.trim().toLowerCase().replace(/[\s_-]+/g, " ");

/** Too short or marked: understood in a query, never added to one. */
function searchable(word: string) {
  return LATIN.test(word) ? word.length > 3 : word.length > 1;
}

type Entry = { word: string; add: boolean };
const BUILTIN: Entry[][] = TABLE.trim()
  .split("\n")
  .map((line) =>
    line.split(",").map((raw) => {
      const w = raw.trim();
      const word = w.replace(/^~/, "");
      return { word, add: word === w && searchable(word) };
    }),
  );
export const BUILTIN_SYNONYM_GROUPS = BUILTIN.length;

/** key → the other words to look for. */
type Index = Map<string, string[]>;
function indexOf(groups: Entry[][], into: Index = new Map()): Index {
  for (const g of groups)
    for (const { word } of g) {
      const key = synonymKey(word);
      const list = into.get(key) ?? [];
      for (const o of g) if (o.add && synonymKey(o.word) !== key && !list.some((x) => x.toLowerCase() === o.word.toLowerCase())) list.push(o.word);
      into.set(key, list);
    }
  return into;
}
let builtin: Index | null = null;

/** Synonym lookup for one account: its own words first (used exactly as entered), then the table. */
export function synonymIndex(own: readonly (readonly string[])[] = []): Index {
  if (!own.length) return (builtin ??= indexOf(BUILTIN));
  return indexOf(BUILTIN, indexOf(own.map((g) => g.map((word) => ({ word, add: true })))));
}

/** Reads what a person typed ("event loop, 事件循环"; also = 、 ；) as one group of distinct words. */
export function parseSynonyms(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.split(/[,，、;；=\n]+/)) {
    const word = raw.trim().replace(/\s+/g, " ");
    if (word && !out.some((o) => synonymKey(o) === synonymKey(word))) out.push(word);
  }
  return out;
}

/** The stored table (JSON), tolerating anything malformed. */
export function readSynonyms(raw: string | null | undefined): string[][] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v
      .filter((g): g is unknown[] => Array.isArray(g))
      .map((g) => g.filter((w): w is string => typeof w === "string" && !!w.trim() && w.length <= SYNONYM_LIMITS.word).slice(0, SYNONYM_LIMITS.words))
      .filter((g) => g.length >= 2)
      .slice(0, SYNONYM_LIMITS.groups);
  } catch {
    return [];
  }
}
