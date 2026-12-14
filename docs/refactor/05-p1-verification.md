# P1 验收记录　物理 Run、数值基准与运行状态

2026-12-13　·　基于 Optical-Fruit-Simulation 的 `63b27fd2445746daceb5b69573b9e15feabeb046`

**已打通环形光源仿真到无标签光谱读取的路径。** 用户可以保存一个物理 Run，读取六个探测器波长，绘制响应曲线。监督训练仍需要独立、可信的样本标签。P1 没有调整传播公式、抽样策略或回归模型。

## 修复与验证

| 项目 | 行为变化 | 已执行的检查 |
|---|---|---|
| R1 随机种子 | 未传值时保留配置，显式传 0 时使用 0。Python 封装器检查内层清单，发现旧二进制忽略种子就停止 | 省略、0、7 和模拟旧二进制。请求与两层清单均记录 0 |
| R2 结果提交 | 先检查产物和状态，再提交成功。Run 模块统一恢复状态，Gateway 只在子进程退出后请求核对 | 故意破坏登记文件后两份状态均为 failed。模拟两次文件写入间中断后可恢复。进程返回 0 也无法覆盖失败清单 |
| R3 物理数据 | 按数据来源读取指定通道，拒绝重复记录、未知样本、缺失波长与非有限值 | 真实 CLI 输出与矩阵逐项一致。读出 1 × 6，y 为 None，监督训练提前报告缺少目标 |
| R4 后端 | 参数覆盖之后检查能力。CUDA 入口也执行同一检查，拒绝统计网格和仅探测轨迹 | 在无 GPU 的构建上验证 validate、run、scan-ring 三个入口均在创建输出前拒绝不支持的组合 |
| R5 深度 | 清单写入实际几何。网格采用径向深度近似，每段 8 个区间共 9 个采样点。球体保留解析定义 | 两类场景分别执行并检查输出清单 |
| R6 取消 | 有限次数回收失败后停止等待标准输出结束，发送一次失败事件，保留进程句柄供关闭时重试 | 30 秒子进程模拟回收失败，2 秒内看到失败事件。另测迟到取消、重复关闭及回收重试 |

R6 原测试在受限环境和正常回环环境表现不同。同一 Python 3.11 环境允许回环后，修改前也能在约 0.5 秒通过。单独的长时子进程测试证实了等待输出的问题。没有将原超时原因简单归为解释器版本差异，也没有放宽超时阈值。

## 验收结果

- 本地 Linux，GNU C++ 16.2.1，C++17，nlohmann/json 3.12.0。开启断言的三个 CTest 目标全部通过。
- Python 3.11.15 全量 unittest 通过 146 项，无跳过。含本机回环的 WebSocket、只读产物 API、演示服务集成测试。
- NumPy 2.4.4、SciPy 1.17.1、scikit-learn 1.8.0 与 P0 对齐。六组基准的 results 完全一致。二进制文件哈希与执行时间允许变化，原基准未改写。
- 两组 Node 教学与渲染测试通过。静态资源校验通过 44 项。
- CI 的 Python 任务增加真实 CLI 构建和基准比较。指定 FRUITSIM_CLI 但文件不存在会失败。未设置时依次查找 build 和 build-mesh，二者都缺失才跳过本地物理用例。
- 本次没有远程运行 GitHub Actions。未编译 CUDA、执行 GPU 数值验证、重建 Unity 或验证实际浏览器画面。CI 使用 Python 3.12，本地测试版本为 3.11。

## 本地复验

在仓库根目录及已安装项目 Python 依赖的环境中运行。首次配置如果没有本地依赖，CMake 会下载 nlohmann/json。指定尚不存在的基准输出目录。

```bash
cmake -S . -B build -DFRUITSIM_BUILD_TESTS=ON -DCMAKE_BUILD_TYPE=Debug -DCMAKE_CXX_FLAGS_DEBUG="-O2 -g0"
cmake --build build --parallel 4
ctest --test-dir build --output-on-failure

export PYTHONPATH=python
export FRUITSIM_CLI="$PWD/build/apps/fruitsim_cli/fruitsim_cli"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
python -m unittest discover -s python/tests -v
python scripts/tests/check_refactor_baseline.py --binary "$FRUITSIM_CLI" \
  --output "$(mktemp -d)/check" --reference docs/refactor/baseline.json
python scripts/tests/probe_run_contract.py --binary "$FRUITSIM_CLI"
```

诊断脚本最后一项会故意破坏临时文件。预期的安全结果如下。

```text
Run v1 valid: True
Requested / Run / CLI seed: 0 0 0
Spectrum shape: (1, 6) unlabelled: True
Validation: artifact hash mismatch: data/probe.csv
Final manifest / status: failed failed
```

## 读取物理光谱

```python
from pathlib import Path
from tempfile import TemporaryDirectory

from fruitsim_ml.workflow import spectrum_from_run
from fruitsim_pipeline.physical_run import PhysicalRunConfig, generate_physical_run

config = PhysicalRunConfig(
    binary=Path("build/apps/fruitsim_cli/fruitsim_cli"),
    config=Path("configs/sphere_ring_detector.json"),
    photons=128,
    seed=0,
)
with TemporaryDirectory() as output:
    run = generate_physical_run(Path(output), "physical", config)
    spectrum = spectrum_from_run(run, quantity="detector_reflectance")
    print(spectrum.wavelengths, spectrum.X.shape, spectrum.y)
```

此例只检查数据流，128 个光子不足以支持仪器性能结论。数学 Run 仍使用 synthetic_reflectance 和代理标签。P2 可从提取区域表、分离网格和分层球开始，继续使用同一份基准做对照。
