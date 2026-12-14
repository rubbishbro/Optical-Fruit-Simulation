# 01　Fruitsim 重构范围与审计结论

2026-12-12　·　[基线提交 63b27fd](https://github.com/rubbishbro/Optical-Fruit-Simulation/tree/63b27fd2445746daceb5b69573b9e15feabeb046)　·　P0 功能盘点

[架构与依赖](02-architecture.md) · [数据模型](03-domain-model.md) · [迁移与验收](04-migration-plan.md) · [实测值](baseline.json)

**第一个交付目标是让一次实验可以被信任。** 用户给定果实、光源、探测器与随机种子后，应能从结果追溯实际使用的几何、后端和参数。无标签的光谱应能独立读取、绘图和比较。只有标签与样本对齐且来源明确时才进入监督建模。

目前已有一条足够短的验收路径。用环形光源配置在 CPU 执行，封装为 Run，读取六个波长的探测器光谱。此路径不需要 Unity、CUDA、WebSocket 或真实糖度标签。它在当前版本会中断，优先打通它可以同时检验仿真、文件和分析三个模块。

## 现在能做什么

以下按用户任务盘点。处置列是重构建议。本次仅新增文档、基准和诊断脚本，保留所有现有实现与资产。

| 任务 | 现有入口和边界 | 处置与保留条件 |
|---|---|---|
| 建立果形 | `fruitsim-shape train / sample / inspect` 和 C++ 统计果形加载器 | 保留训练、采样、PLY 导出与来源信息。品种标签未经核实，继续标注 |
| 设置仿真 | `fruitsim_cli validate / devices / run / scan-ring`，JSON v1 | 保留入口及文件名，统一处理配置与命令行覆盖项 |
| 执行输运 | CPU 分层球和双层统计网格，CUDA 分层球。支持铅笔、Gaussian、环形光源与圆形探测器 | 保留 CPU 参考实现，先检查后端能力。网格与球的深度定义分开记录 |
| 统计与导出 | R/T/A、径向分布、区域光程、吸收网格、轨迹、性能和清单 | 保留独立统计含义与通用区域表，果皮和果肉兼容列移到导出层 |
| 封装实验 | `fruitsim-pipeline simulate-physical / generate-math / validate-run / audit-run` | 保留两种来源。物理 Run 当前仅一个样本、无实测标签。数学 Run 提供代理标签 |
| 通用建模 | `fruitsim-ml generate-demo / validate-data / train`，长表、模型搜索和保存 | 保留 MLR、PLSR、SVR、RF 及分组评估。核对预处理边界后共享算法 |
| 教学分析 | `run-workflow / visualize-run`，SNV、SG、PCA、CARS、PLSR、阶段缓存与回放 | 保留算法和旧实验读取。将教学事件从计算函数移出，PCA 与 CARS 当前可并行分析 |
| 导入实验数据 | `validate-experimental` 与 `fruitsim_ml/datasets` 的 v2 表格 | 保留多通道、测量编号、单位和缺失值校验。仓库的 hu_lwt_2024 标记为 pending |
| 运行与取消 | Gateway 的 `run.start` 仅接受 math，另有事件回放、取消和只读产物接口 | 保留协议和事件重放，收回 Gateway 直接改写实验文件的职责 |
| 演示与研究 | ImGui 工作台、Unity/WebGL、Blender、教学数据包、学生演示入口和研究脚本 | 保留可用入口。三维预览、历史结果、预生成教学数据必须各自显示来源 |

## 哪些问题阻碍了这条路径

| 编号 | 证据与影响 | 首个验收条件 |
|---|---|---|
| R1　种子 | **实测**。给 `sphere_ring_detector.json` 传 0，Run 记录 0，内层 CLI 清单为 20260819。[CLI 仅覆盖正值](https://github.com/rubbishbro/Optical-Fruit-Simulation/blob/63b27fd/apps/fruitsim_cli/main.cpp#L117-L122) | 未给种子时继承配置。显式 0 与正数均生效，内外清单一致 |
| R2　结果状态 | **实测**。登记后修改临时产物，校验报哈希错误，调用 fail 后两份状态仍是 completed。[完成顺序](https://github.com/rubbishbro/Optical-Fruit-Simulation/blob/63b27fd/python/fruitsim_pipeline/run_manager.py#L252-L259) | 校验失败只能发布失败终态，不能先发成功事件 |
| R3　光谱读取 | **实测**。真实 CLI 生成的 Run 通过 9 个产物的目录校验。物理表写入 detected_reflectance，[读取器](https://github.com/rubbishbro/Optical-Fruit-Simulation/blob/63b27fd/python/fruitsim_ml/workflow.py#L1484-L1511) 查找 reflectance，抛出 KeyError | 能读出 1 × 6 的指定物理量。无标签时允许查看，禁止监督拟合 |
| R4　后端能力 | **静态审查**。[加载器](https://github.com/rubbishbro/Optical-Fruit-Simulation/blob/63b27fd/src/io/config_loader.cpp#L77-L111) 为网格附带球体，[CUDA](https://github.com/rubbishbro/Optical-Fruit-Simulation/blob/63b27fd/src/cuda/cuda_backend.cu#L692-L745) 读取球层半径。未见网格或专用探测轨迹采样的能力拦截 | 不支持的组合在设备分配前报错，不生成看似成功的输出 |
| R5　深度说明 | **源码与产物核对**。[网格](https://github.com/rubbishbro/Optical-Fruit-Simulation/blob/63b27fd/src/geometry/mesh_geometry.cpp#L256-L276) 沿线段取 9 点，按局部径向表面估深。清单仍写球体公式 | 清单声明实际几何、算法及采样间隔数，保留历史结果原文 |
| R6　取消时序 | **环境相关**。模拟子进程无法回收的用例在 Python 3.11.15 超时，3.14.8 单测通过。尚未定位根因 | 排查进程输出管道、回收任务和终态发布顺序，在支持环境验证 |

R1–R3 可用同一个[诊断脚本](../../scripts/tests/probe_run_contract.py)复现。R4 涉及潜在的物理模型误用，须在进一步使用网格与 CUDA 组合前处理。本轮未实测 GPU。

## 哪些东西可以退役

| 候选 | 退役条件 |
|---|---|
| 第二份 SNV 计算、CPU/CUDA 重复的主机端统计 | 常量光谱、普通光谱、单位与归约结果均通过对照，再迁移调用点 |
| 用球体代存网格区域信息 | 区域名称、编号、中心和深度尺度有独立来源，网格回归通过 |
| Gateway 自行修补状态文件 | 子进程退出后的恢复接口覆盖中断、取消与迟到事件 |
| 冗长页面脚本中的内联样式与绘图分支 | 已保留现有交互与教学数据回放，渲染测试通过 |

**明确暂缓**　整体目录搬迁、删除 Unity 或 ImGui、引入 Three.js 或 pybind11、改写全部内核、训练真实 SSC 模型。它们都不影响首条路径的验收。是否更换前端应由相同场景的交互、资源占用与维护成本对照决定。

**完成标准**　从任一结果都能回答它来自哪个样本、用了哪种物理量、在哪个后端执行、校验是否通过、是否有标签。先把这五个问题答清楚，再扩展展示功能。
