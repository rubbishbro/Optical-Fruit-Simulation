# 04　迁移计划与可复现基准

[范围与问题编号](01-project-scope.md) · [架构](02-architecture.md) · [模型](03-domain-model.md) · [基准 JSON](baseline.json)

**P0 历史快照**　最新进度见 [P1 验收记录](05-p1-verification.md)。　P0 已完成源码与功能盘点。P1 已采集六组 CPU 与 ML 样例，并在同一环境再次执行。两份报告中 results 完全相同。尚未接入 CI，也未修改生产逻辑。已知错误单独复现，不将错误行为设为长期验收标准。

## 首批变更建议

每项单独提交，先写一个在旧实现上失败的测试，再修对应边界。回退任何一项都不应要求重写已有 Run。

| 顺序 | 变更范围 | 验收与回退 |
|---|---|---|
| 1 | 固定 CI 中的 CLI 路径，给 `test_physical_run.py` 增加可指定的二进制入口 | 同一任务先构建再运行集成用例，必测环境缺二进制直接失败。保留旧路径作为本地兼容项 |
| 2 | R1，CLI 区分未传入种子与显式 0 | 省略、0、正数三组实测。核对两层清单和相同有效种子的数值输出。回退时标注受影响 Run |
| 3 | R4、R5，在覆盖参数后检查后端能力，输出正确的深度说明 | 无 GPU 也能测试不支持组合。GPU 可用时另跑 CUDA 测试。回退后暂禁未验证组合 |
| 4 | R2，Run 模块先校验后提交，收拢 Gateway 恢复入口 | 修改已登记文件、模拟中断、迟到取消和正常完成。文件状态与唯一终态事件一致。旧 Run 只读 |
| 5 | R3，新增按来源读取光谱的适配器 | 保留数学 Run 行为。物理 Run 读出六列、无标签。错误通道、重复键、缺波长必须给出明确错误。保留旧入口作为调用外壳 |
| 6 | R6，复核取消超时的环境差异 | 记录解释器、子进程退出、管道 EOF、回收任务和事件时序。未定位前不通过放宽超时掩盖问题 |

现有 CI 的 CPU 和 Python 分属不同任务，前者构建到 build，后者的物理测试查找 build-mesh。仅靠现有绿色测试无法证明两端已经联通。

## 如何复现

从仓库根目录执行。使用有 NumPy、SciPy 和 scikit-learn 的 Python，依赖范围见 `python/pyproject.toml`。首次配置按 CMake 规则优先使用系统 nlohmann/json，缺少时下载 3.12.0。以下命令适用于本次 Linux / GNU 环境，保留 C++ assert。

```bash
cmake -S . -B build-mesh -DFRUITSIM_BUILD_TESTS=ON \
  -DCMAKE_BUILD_TYPE=Debug -DCMAKE_CXX_FLAGS_DEBUG="-O2 -g0"
cmake --build build-mesh --parallel 4
ctest --test-dir build-mesh --output-on-failure

export PYTHONPATH=python
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
cli=build-mesh/apps/fruitsim_cli/fruitsim_cli
parent=$(mktemp -d)

python scripts/tests/check_refactor_baseline.py --binary "$cli" \
  --output "$parent/check" --reference docs/refactor/baseline.json
python scripts/tests/probe_run_contract.py --binary "$cli"
```

[六组基准脚本](../../scripts/tests/check_refactor_baseline.py)仅写入新目录。新结果在 `$parent/check`，包含原始表、生成的均匀球配置、数学样本和实验文件。省略 --reference 时只跑内置断言并生成候选报告。不要自动覆盖受版本控制的参考文件。

[诊断脚本](../../scripts/tests/probe_run_contract.py)在独立临时目录运行，主动改变其中一份测试产物。它报告观察值，退出成功仅表示复现过程执行完毕。P0 输出如下。

```text
Run v1 valid: True
Requested / Run / CLI seed: 0 0 20260819
Spectrum reader: KeyError('reflectance')
Validation: artifact hash mismatch: data/probe.csv
Final manifest / status: completed completed
```

修复后应看到三个种子均为 0、光谱形状 (1, 6)、unlabelled 为 True。哈希不一致仍需报错，最后两份状态均为 failed。

## 六组冻结样例

提交 `63b27fd2445746daceb5b69573b9e15feabeb046`。GNU C++ 16.2.1，nlohmann/json 3.12.0，Python 3.11.15，NumPy 2.4.4，SciPy 1.17.1，scikit-learn 1.8.0。计算种子 1234。形状种子沿用网格配置的 42。计时为首轮单次观察，CPU 取后端耗时，ML 包括生成数据和保存实验，均不用于性能验收。

| 样例 | 输入和规模 | 观察值 | 首轮秒数 |
|---|---|---|---:|
| B1 均匀球 | 半径 10 mm，折射率 1，无散射，μa 为 0.05 mm⁻¹，50,000 光子 | 800 nm 下 T 为 0.37198，解析值 exp(−1) 约 0.36788 | 0.010 |
| B2 分层球 | sphere_pencil，11 个波长，每波长 2,048 | 800 nm 下 R 为 0.56162693，A 为 0.43837237 | 1.708 |
| B3 统计网格 | mesh_pencil_detector，3 个波长，每波长 32 | 800 nm 下穿透深度中位估计 18.11497 mm。探测权重全部来自表面镜反射 | 3.223 |
| B4 环形照明 | sphere_ring_detector，6 个波长，每波长 4,096，单线程 | 800 nm 接收 10 个光子，探测效率 0.00152728 | 1.723 |
| B5 线程一致性 | 与 B4 同配置，4 线程，5 个归约批次 | summary、instrument、instrument_regions 三份 CSV 与 B4 逐字节相同 | 0.721 |
| B6 合成分析 | 120 样本，6 批，51 波长，SNV → CARS → PLSR | 校准 80、验证 40，选中 11 个波长。验证 RMSE 0.08138，R² −1.13776 | 0.254 |

B3 光子数很小，只检查程序行为。B4 接收计数也很少，不能据此优化仪器。B6 的目标为合成代理量，负 R² 表明本次验证误差大于直接使用验证集均值的基准误差。不能把这些值当作真实糖度预测的性能证据。

### 如何判定差异

- B1 沿用物理测试的绝对误差界限，T 偏差小于 0.01，R 和能量残差绝对值均小于 10⁻¹²。其余仿真开启轮盘赌，保留实际残差，避免误套 B1 的阈值。
- B1 至 B5 检查波长、发射数、有限值、零边界失败、零事件上限终止、探测归一化。B5 另外做同一次执行中两个线程设置之间的字节比较。
- B6 冻结生成参数与输入 CSV 哈希、方法链、验证索引、选择索引和评估指标，检查校准组与验证组无交集。
- 对照 JSON 的 results 子树。字符串、哈希、索引等精确一致。浮点数相对容差 10⁻⁸、绝对容差 10⁻¹⁰，按 math.isclose 判断。版本、二进制哈希和时间只记录。该范围用于同环境重放，不能用于 CPU 和 GPU 的统计等价判断。
- 变动随机流、指标定义或库版本时，先区分输入差异、计算差异和格式差异。在独立变更中附原因、旧值和新值。统计等价需要多种子测试与事先选定的误差标准。

## 测试记录与剩余范围

C++ 三个 CTest 目标通过。Python 抽取 10 个模块共 83 项，首轮 81 通过，2 项出错。WebSocket 测试获准使用本机回环后通过。取消失败场景在 3.11.15 单独重跑仍超过 15 秒，系统 Python 3.14.8 单独运行通过。未声称 83 项在同一环境一次全绿。

```bash
python -m unittest -v python.tests.test_workflow python.tests.test_workflow_correctness \
  python.tests.test_run_contracts python.tests.test_physical_run python.tests.test_pipeline_math \
  python.tests.test_audit python.tests.test_shape python.tests.test_experimental_dataset \
  python.tests.test_protocol python.tests.test_orchestrator
node scripts/tests/test_ml_renderer.js
node scripts/tests/test_ml_teaching.js
python scripts/verify_web_teaching_assets.py --require-catalog
```

两组 Node 测试及 44 项静态资源检查通过。未覆盖 CUDA 设备、完整 Unity/WebGL 构建、浏览器交互或真实测量数据的训练。

## 后续阶段与停止条件

| 阶段 | 最小变更 | 进入下一步的条件 |
|---|---|---|
| P1 | 基准接入 CI，修复最短路径的缺陷 | 旧实现问题有独立回归测试。每次更改都能区分修复与数值漂移 |
| P2–P3 | 提取区域与几何模型，分开计分与传播 | 分层球、网格与线程一致性通过，深度定义可追溯 |
| P4–P5 | 从 SNV 提取纯函数，统一通道读取与标签校验 | 数学案例可回放，物理光谱可绘图，误用标签有明确诊断 |
| P6–P7 | 共享主机统计，统一任务状态恢复 | CUDA 支持组合按多种子检查，失败与取消均可恢复 |
| P8–P9 | 先做一个可用视口和同一 Run 的图表，再决定前端去留 | 新旧入口有对照测试，已登记数据及教学文件可读，再退役旧模块 |

任何阶段出现未解释的物理量变化、标签来源丢失或新旧读取不一致时，停止该模块切换，保留原入口与旧文件，定位差异后再继续。
