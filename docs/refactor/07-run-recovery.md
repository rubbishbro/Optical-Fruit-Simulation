# P7 任务状态和恢复

## 先看哪份记录

Run 模块负责实验文件。新建 Run 的 `manifest.json` 保留原有 `status` 字段，并在 `status_snapshot` 中提交完整状态，包括阶段、进度、时间、错误码和消息。`status.json` 供读取器直接使用。两次替换之间出现中断时，以 manifest 为准。校验器会比较整份状态，同一阶段的旧进度也会被拒绝。只读 Web API 在两份记录不一致时对摘要和产物返回 503。

Gateway 负责启动子进程、取消、等待退出和发布事件。只有工作进程能提交成功。Gateway 确认退出后调用 Run 模块的 `resolve_after_exit`。已提交的终态优先，成功还要通过文件和已登记产物的哈希校验。校验失败时网关报告 `invalid_run`，不覆盖原提交，也不补写成功状态。未提交成功的进程即使返回 0，仍判为 `incomplete_run`。

## 手动检查

在仓库根目录把最后一个参数换成实际 Run 目录。

```bash
export PYTHONPATH=python
python -m fruitsim_pipeline validate-run results/web_demo/runs/example
python -m fruitsim_pipeline repair-status results/web_demo/runs/example
python -m fruitsim_pipeline validate-run results/web_demo/runs/example
```

`repair-status` 只修复已经提交终态的状态文件。重复执行不会改写一致的文件。它不会重跑实验、变更产物或把进行中的任务判为失败。缺少快照的旧版 Run 仍可读取和校验。旧文件冲突时保留原样，需从备份核对。

## 网关重启

用原来的 `--journal` 和 `--output-root` 重启，保留输出目录下的 `.workers`。一个事件日志由一个 Gateway 写入。POSIX 下 CLI 启动时会对日志加排他锁。事件日志只记录当前网关管理的任务，恢复过程不扫描其他实验目录。

| 观察到的情况 | 处理方式 |
|---|---|
| 已接收还未启动，且没有 Run 目录 | 根据已记录的有效取消请求，报告取消或网关中断 |
| Linux 子进程仍持有自己的文件锁 | 保留进度，每两秒再检查。重启后无法直接取消旧进程 |
| 锁已释放，任务已提交终态 | 校验并恢复状态，补发一次缺失的终态事件 |
| 锁已释放，任务仍处于中间状态 | 已记录有效取消时写入 cancelled，否则写入 failed 和 gateway_interrupted |
| 无法确认退出，例如旧日志没有锁信息 | 只接受已提交的终态。未完成的 Run 继续等待，不根据 PID 或时间猜测 |
| 已报告子进程回收失败，随后确认退出 | 仅处理 Run 文件，保留原控制失败事件，不再发布第二个终态 |

Linux 进程存活判断依赖本地文件系统的 flock 和工作进程保持继承的文件描述符。内置 generate-math 满足此条件。自定义命令若关闭该描述符或转交给其他进程，不能依赖这一判断。其他平台采用无锁保守路径。本轮覆盖的是进程中断后的状态恢复，未实现计算断点续跑或机器断电后的事务保证。

## 命令与回放

网关先检查参数，在一条 JSONL 记录中保存成功 ACK 和对应事件，再调度启动或取消。自动分配的任务编号会写入事件顶层。重启后相同 command_id 返回原 ACK，已接收的 run_id 保留。终态事件先写入日志，再尝试广播。广播失败时可按序号回放。

旧日志中的独立 ACK 和事件可以继续读取。工具直接解析新日志时需要读取 command_ack 记录中的可选 event 字段。未写完且无法解析的最后一行会被截去，已换行的损坏记录会阻止启动。保留日志副本后再排查这些完整记录。WebSocket 协议版本保持不变。

## 复查命令

```bash
PYTHONPATH=python python -m unittest -v python.tests.test_run_recovery \
  python.tests.test_pipeline_math python.tests.test_orchestrator \
  python.tests.test_protocol python.tests.test_gateway_cli python.tests.test_serve_webgl_demo_api
```
