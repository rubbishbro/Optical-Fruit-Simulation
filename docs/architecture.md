# fruitsim 仓库地图

CPU 已支持双层统计网格参考输运，CUDA 仅支持分层球。当前使用标量光传输。
[重构验收记录](refactor/05-p1-verification.md)列出了真实 CLI 的测试入口与数据边界。

## 1. 从哪里开始

按下面顺序阅读最容易建立全局概念：

1. [`README.md`](../README.md)：构建、启动命令和 demo 入口。
2. [`GUIDE.md`](GUIDE.md)：工程约束、单位、验证方法、CUDA/ML 环境和限制。
3. [`docs/TECHNICAL_CHAIN.md`](TECHNICAL_CHAIN.md)：从配置到光子事件、计分和输出的逐文件说明。
4. [`include/fruitsim/transport/simulation.hpp`](../include/fruitsim/transport/simulation.hpp)：核心问题定义、光子状态和结果结构。
5. [`src/transport/monte_carlo.cpp`](../src/transport/monte_carlo.cpp)：CPU 单光子生命周期。
6. [`src/cuda/cuda_backend.cu`](../src/cuda/cuda_backend.cu)：CUDA 对应实现。
7. [`python/fruitsim_ml/train.py`](../python/fruitsim_ml/train.py)：SSC 模型比较入口。

## 2. 顶层目录职责

```text
include/fruitsim/       C++ 稳定公共接口
src/                    C++/CUDA 实现及对应的 CMake 库目标
apps/fruitsim_cli/      无界面、可复现的仿真和扫描入口
apps/fruitsim_gui/      当前 Dear ImGui/ImPlot 研究工作台（CPU 优先）
apps/fruitsim_unity/    Unity/Blender 教学演示：光学场景 + WebGL 教学页（合成数据）
python/fruitsim_ml/     数据校验、特征、预处理和 SSC 回归
python/fruitsim_pipeline/   Run 封装、校验及终态恢复
python/fruitsim_gateway/    任务生命周期和事件分发
python/fruitsim_protocol/   命令、事件日志与传输
python/fruitsim_shape/  点云训练、PCA 苹果采样和网格导出前的形状层
python/tests/           Python 形状和端到端 smoke 测试
tests/                  C++ 单元、物理、shape loader、CUDA 测试
configs/                版本化仿真/ML/benchmark 配置
data/                   文献表、schema、shape artifact、合成数据
assets/                 Blender 参考场景与教学发布图（`assets/figures/`）
docs/                   当前指南、技术链、形状说明和仓库地图；docs/history/ 为已完成工作包与验收报告
scripts/                构建/启动入口（顶层）+ figures/ + research/ + tests/
results/                可重建的本地运行输出，不作为源码接口；见 results/README.md
build*/                 本地 CMake 构建产物，不提交
```

## 3. C++ 依赖方向

```text
core
  ↓
geometry   optics
  ↓         ↓
transport
  ↓
runtime ──→ io
  ↓
fruitsim_cli / fruitsim_gui
```

- `core`：`Vec3`、`Ray`、单位基础类型、Philox 计数型随机数。
- `geometry`：解析 `LayeredSphere` 用于生产 transport；`StatisticalFujiShape` 提供形状数据和
  网格表示，`MeshGeometry` 提供 CPU reference 的闭合三角网格求交（外层 + 径向内缩内层）。
- `optics`：光学参数校验、HG、Snell 和非偏振 Fresnel。
- `transport`：场景与运行参数 `SimulationProblem`、`PhotonState`、MC 生命周期、R/T/A、detector 和路径统计。
- `runtime`：CPU batch 调度和可选 CUDA backend 的运行适配。
- `io`：JSON 配置加载、CSV 结果和 manifest 写出。

不要在 GUI 中复制物理公式；不要在 transport 中写死 GUI 或 SSC 逻辑。

## 4. 输运几何与区域编号

一个 `SimulationProblem` 只持有一种 `Geometry`。几何实现负责求交、深度、中心和包围半径，
场景按从内到外的顺序保存区域名。材料表、吸收统计、探测路径和输出列使用同一组区域编号。
构造场景时检查名称数量和几何区域数是否一致，并拒绝空名称。

```text
LayeredSphere
  └── CPU/CUDA photon boundary 和 Fresnel 的解析几何

StatisticalFujiShape + MeshGeometry
  └── Zenodo 点云学习的平均径向形状/PCA 随机网格
      └── 可采样、验证、导出和显示
      └── CPU reference transport 在闭合三角网格上求交（外层 + 径向内缩内层）
          └── CUDA 网格后端尚未实现
```

展示界面应同时显示 `display_geometry` 和 `transport_geometry`；只有 `configs/mesh_pencil_detector.json`
这类 `domain.type=statistical_mesh` 的运行才让光子在网格内部传播。

### C++ 调用迁移

原来写在 `SphereLayer` 中的半径和名称分别传入球体与场景。下面两个场景使用相同的区域编号。
网格示例的 `outer` 是从形状模型采样得到的 `StatisticalShapeMesh`。

```cpp
using namespace fruitsim;
const Vec3 center{0, 0, 0};
SimulationProblem sphere{LayeredSphere{center, {39.0, 40.0}}, {"flesh", "skin"}};
SimulationProblem mesh{MeshGeometry::from_radial_shell(outer, center, 1.0), {"flesh", "skin"}};
```

- `Scene` 持有几何、区域、光源、探测器、光谱和外部介质。为保持现有字段访问方式，
  `SimulationProblem` 继承它并增加执行参数、计分选项和实验元数据。
- 区域名同时用于材料查找和导出列名。名称必须非空、唯一，禁止使用 `total`、逗号、双引号和换行符。
- 用 `problem.region_count()` 和 `problem.region_name(i)` 获取区域信息。
- 原先访问 `problem.domain` 的通用代码改用 `problem.geometry()`。仅在输出网格时查询
  `problem.geometry().mesh()`，球体场景返回空指针。CUDA 先验证后端支持当前场景，再读取
  `problem.geometry().sphere().radii_mm()`。
- JSON v1 仍按 `layers_inner_to_outer` 指定名称。球体使用每层的 `outer_radius_mm`。
  网格保留两层，允许省略该字段。旧配置中的球层半径不参与网格计算。

### 光源、探测器和配置校验

[`source.hpp`](../include/fruitsim/transport/source.hpp) 提供光源参数、发射位置和方向的采样接口。
[`detector.hpp`](../include/fruitsim/transport/detector.hpp) 提供探测器参数、接收判定和数值孔径转换。
两个头文件都可单独使用。原来包含 `monte_carlo.hpp` 的代码仍可调用这些接口。

[`simulation_validation.cpp`](../src/transport/simulation_validation.cpp) 分两步检查场景。
加载时调用 `validate()`，按顺序检查光源、探测器、外部介质、执行选项、计分选项和各波长的材料。
CLI 应用命令行覆盖值后，调用 `validate_backend()` 检查最终选择的后端是否支持该场景。
这样，配置中指定 CUDA 的网格场景仍可用 `--backend cpu` 运行。

### CPU 传播、计分和轨迹

`simulate_batch` 与 CPU 后端共用 `transport_batch`。每批只选择一次具体几何。
`run_batch` 创建批次累加量，为每个光子初始化独立随机数流，采样光源并寻找入射点。
传播器只接收当前几何、执行选项、外部折射率、当前波长的材料和批次结果。
`ScoringContext` 提供计分选项、探测器、中心、半径、边界容差和接收回调。
`BatchTransport::propagate` 每次循环处理一次碰撞或界面事件。每个命中样品的光子对应
一个 `PhotonScoring` 实例，只读光子状态，累积光程、深度、吸收和探测结果。计分不消耗随机数。

- 首次入射后抽取光学厚度。反射和折射都保留剩余光学厚度。碰撞后仍存活的光子才会重新抽样。
- 碰撞距离与界面距离相等时先处理界面。全内反射不额外抽取反射判定随机数。
- 到达事件上限时，仍在样品内且未完全吸收的光子先接受低权重存活判定。只有存活者计入
  `max_event_terminations`。边界查找失败、随机淘汰和事件上限终止均只累计一次丢弃权重。
- 传播段在移动到终点之后、改变方向和区域之前计分，光程归入出发区域。
- 入口镜面反射的光程和深度为零。被接收时单独保存一个外部轨迹点，剩余权重继续传播。
- `trajectories.csv` 按光子编号限制记录范围。`detector_rays.csv` 按接收贡献抽样。
  两张表中 `detector_accepted` 均表示最终是否接收，`detector_accepted_at_event` 表示记录该点时
  已知的状态。出射判定发生在记录末点之后。入口和出射均被接收时，同一光子可贡献两次。
- CPU 每波长复用工作线程，在途和待合并批次合计至多为线程数的两倍。并行批次先记录接收编号与
  入口权重，按批次顺序交给独立随机流做蓄水池抽样。单线程直接抽样。每波长最多保留 K 条
  探测轨迹。入口反射只需重建入射点，组织返回按原 Philox 流重放入选光子，重放计分全部丢弃。
  普通轨迹和计分网格另占内存。CUDA 目前只支持普通轨迹。
- CPU 和 CUDA 保留各自的归并顺序，共用 `WavelengthStatistics::finalize` 计算归一化、
  标准误、能量残差、深度分位数、接收效率和分区光程。

## 5. 配置到结果的入口

仿真：

```text
configs/*.json
  → load_simulation_config()
  → SimulationProblem::validate()
  → CLI 参数覆盖与 validate_backend() 能力检查
  → ITransportBackend::run()
  → write_simulation_results()
  → summary.csv / instrument.csv / trajectories.csv / effective_config.json / manifest.json
```

`SimulationResult` 记录计划波长数和每波长计划光子数。实际量按波长读取。
`complete_for()` 要求状态为完成且波长顺序和各波长计数均匹配。全部完成后收到取消请求仍视为完成。
中途取消只返回已计算的数据，正式写出器会在创建目录前拒绝它。后端异常继续向调用方传播。

`effective_config.json` 保存参数覆盖后的输入，散射系数统一为 mm⁻¹。
`manifest.json` 记录其 SHA-256、编译器、软件版本、后端和实际计数。
物理 Run 适配器核对摘要与计数，并将快照登记为 `cpp_effective_config`。
旧版 CLI 无快照时沿用原流程。重跑半径扫描需要搭配 `ring_scan_config.json` 与
`ring_scan_manifest.json` 中的 `ring_radii_mm` 列表。

当前主要配置：

- `sphere_pencil.json`：总反射/透射基础 demo。
- `sphere_ring_detector.json`：环形光源 + 中央圆形 detector。
- `bench_ring_detector.json`：20k/100k/1M 光子吞吐测试。
- `mesh_pencil_detector.json`：统计三角网格上的 CPU reference transport。
- `fresnel_check.json`：界面 Fresnel 验证。
- `guided_paths.json`：研究脚本（`scripts/research/`）使用的引导路径配置，格式与 CLI 仿真配置不同。
- `ml_train.json` / `ml_smoke.json` / `ml_group_smoke.json`：Python SSC 训练、冒烟与分组冒烟实验。

ML：

```text
long CSV
  → validate_dataset()
  → feature builder
  → preprocessing Pipeline
  → MLR/PLSR/SVR/RF
  → metrics.json / predictions.csv / pipeline.joblib
```

`simulate-physical` 将 C++ 的 instrument.csv 封装成 synthetic_physics Run。
`spectrum_from_run()` 从该 Run 读出 detector_reflectance 矩阵，保留无标签状态。
`generate-math` 的代理光谱和标签单独处理。物理 Run 目前没有真实 SSC 标签，不能直接训练回归模型。

Python 的公开调用仍在 `fruitsim_ml.workflow`。读取和绘图共用 `run_spectra.py`，
数值计算位于 `preprocessing.py` 与 `chemometrics.py`。模块职责、通道和历史回放见
[P4–P5 分析链路](refactor/06-python-analysis.md)。

## 6. GUI 与教学前端当前边界

当前 [apps/fruitsim_gui/main.cpp](../apps/fruitsim_gui/main.cpp) 是轻量研究面板：

- 可以加载配置、启动 CPU 仿真、读取 R/T/A 和 ML 指标。
- CUDA 可由 CLI 使用，但主 GUI 尚未提供完整 backend 选择和 CUDA 任务控制。
- 尚未实现 OpenGL 3D viewport、网格导入、ring/detector 场景、路径重放和 fluence 体绘制。
- StatisticalFujiShape 的 Matplotlib 查看器是独立 Python 工具，不是主 GUI。

### Unity/Blender 教学前端（`apps/fruitsim_unity`）

`apps/fruitsim_unity` 当前提供的是**教学演示**，不是 C++ transport 的替代实现：

- 三维环形光照 + 探测器的可视化场景、程序化苹果生成，以及 WebGL 导出。
- `Assets/WebGLTemplates/FruitsimDemo/` 内嵌一个独立的 ML 教学页，读取预生成的合成
  StageRun bundle；它不调用 C++ transport，也不是逐苹果 detector 输出。
- Blender 参考场景与导出脚本位于 `assets/blender/` 和
  `scripts/export_blender_ring_rig_to_unity.py`。
- 其光学参数与 ML 数据当前**不是**实时依赖关系。界面必须保持“物理装置”与“合成教学数据”
  的边界，不得声称 Unity 仿真生成了 ML 光谱矩阵。
- 若要让该前端进入生产链路，应通过版本化 job、scene manifest 和 trajectory 协议调用 CLI，
  而不是复制 C++ transport。

## 7. 修改代码时的边界

常见修改位置：

| 需求 | 首选位置 |
| --- | --- |
| 新增光学公式 | `include/fruitsim/optics/` + `src/optics/` + physics tests |
| 新增几何类型 | `geometry`，先做 CPU reference，再接 runtime |
| 改变 photon lifecycle | `src/transport/monte_carlo.cpp`，同步 CUDA 和物理测试 |
| 新增输出字段 | result structs、`src/io/result_writer.cpp`、schema/docs |
| 新增光源或探测器参数 | `source.hpp` 或 `detector.hpp`、配置加载器、JSON schema、CPU/CUDA 实现 |
| 修改场景校验或后端支持范围 | `src/transport/simulation_validation.cpp` 和对应测试 |
| 新增 ML 特征 | `python/fruitsim_ml/features.py` + schema/训练测试 |
| 改 GUI | `apps/fruitsim_gui/`，不要把展示逻辑放进 transport |
| 点云/PCA 形状 | `python/fruitsim_shape/` 和 `include/src/...statistical_fuji_shape` |

## 8. 推荐验证顺序

```bash
cmake --build build-cuda --parallel
ctest --test-dir build-cuda --output-on-failure

env PYTHONPATH=python python -m unittest discover \
  -s python/tests -p 'test_*.py' -v

env PYTHONPATH=python python -m fruitsim_ml train \
  --config configs/ml_smoke.json

python scripts/verify_web_teaching_assets.py --require-catalog
node scripts/tests/test_ml_teaching.js
node scripts/tests/test_ml_renderer.js
python scripts/tests/test_ml_browser.py
```

CUDA 测试在没有可见设备时应报告 skip，而不是伪造 GPU 结果。合成 ML 结果只能验证软件
流程，不能作为真实 SSC 精度结论。
