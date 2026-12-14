# Fruitsim Studio · 教学实验台

本目录是教学实验台源码。独立页保留 Times New Roman、宋体与原有动画，优先离线运行。读取已完成的物理实验时用项目自带的只读服务。Blender 装置、CPU 双层球实验和带合成标签的机器学习案例各有独立来源。

## 打开实验台

[在线体验](https://rubbishbro.github.io/Optical-Fruit-Simulation/) · [直达算法教学](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab) · [直达光子轨迹](https://rubbishbro.github.io/Optical-Fruit-Simulation/#photon)

在线版用于课堂演示和 ML 计算过程可视化，使用内置记录。需要「读取 Run」时请使用本地服务。

从 [GitHub Releases](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest) 下载单文件 HTML，或解压 `Fruitsim-Studio.zip` 并打开 `static/index.html`。ZIP 根目录含只读服务和三个示例 Run。以下开发命令适用于源码检出，在本目录使用 Node 22、npm 构建。

```sh
npm ci
npm run build
npm test
```

想看一个典型的组织边界，进入「光子轨迹」，选择 5 mm、500 nm、光子 114，把进度拨到事件 15，面板应显示果肉。点「同步查看二维投影」，返回三维时仍停在同一事件。

## 选择课程

进入「算法教学」。桌面端上排按阶段分组，下排只显示当前组的课程。900 像素及以下使用分组面板，标题保留当前阶段与课程。信号来源、数据准备可直接进入。其他阶段先展开，再选择课程。切换分组时仍保留原课程及其播放位置，按 Esc 或点击外部返回。导航聚焦时可用方向键移动，用 Enter 或空格选课。桌面端按 ↓ 进入课程行，按 ↑ 返回阶段行。

| 阶段 | 可选课程 |
|---|---|
| 信号来源 | 传感器的信号来源 |
| 数据准备 | 原始光谱与批次划分 |
| 光谱预处理 | 按波长标准化、SG、SNV |
| 特征工程 | PCA、CARS |
| 回归建模 | PLSR、MLR、SVR、RF |
| 评估与对比 | 八条建模流程对比、预测误差与留出评估 |

想看模型盲选，进入「算法教学 → 评估与对比 → 八条建模流程对比」，选 SG，点「逐折」。绿色柱显示当前流程减参照的误差，低于零表示改善。「锁定流程并揭示」只展示该流程在最后两批的结果。「进入讲解回放」开放全部指标和其他课程。「计算流程」可查阶段、数据划分和波长。盲选约束的是课堂展示顺序。文件已包含答案，学生在之前看过回放、重开页面或自行读数据都可能知道答案。

## 打开已完成的 Run

从此目录运行 `python3 serve.py`，在浏览器访问 `http://127.0.0.1:8080/`。要读取自己的结果目录可用 `python3 serve.py --runs-root /绝对路径/runs`。关闭服务用 Ctrl+C。不要把项目根或 runs 当静态网站根目录。

部署包的 `runs/` 含以下三个样例。源码仓库不跟踪生成的 Run，开发时可以将解压后的 `runs/` 复制到本目录，或通过 `--runs-root` 指定其路径。按「读取 Run」输入编号。

| Run ID | 观察内容 |
|---|---|
| traced-05 | 5 mm。先读谱，再点「载入接收轨迹」。900 nm 接收 45 条，保存 4 条 |
| ring-05 | 同批设置的旧 Run。900 nm 读数相同，未登记接收轨迹 |
| trial-08 | 从 traced-05 复制，半径改为 8 mm。900 nm 接收 13 条 |

读取中可按 Esc 或关闭对话框取消，失败时保留上次成功打开的实验。更换物理 Run 时会刷新传感器数据，独立的算法课程、进度及盲选决定保留到本次页面关闭。

已完成的单样本 synthetic_physics 环形实验按 Run ID、样本 ID、波长和带单位的固定列绑定。读取前核对登记角色、字节数和 SHA-256，独立核对样本表与长表。摘要以本地 Run 索引为信任起点，不能用于证明恶意替换的索引真实。普通轨迹不能代替接收轨迹。当前三维投影仅支持内置几何配置对应的双层球与圆形探测器，其他环形参数组合只保留可验证的仪器表。任意网格、任意格式 CSV 和多样本外部 ML 数据不在本版导入范围内。

## 复制草稿和执行

在支持的 CPU Run 中点「新建草稿」，只改环半径和新编号。网页提供投影预览与本机命令。Web 服务不启动计算。命令行从父 Run 的已登记生效配置复制参数，先检查原始摘要和新 ID，再调用原有物理流程。下面的示例从代码包根目录执行，使用 Python 3.11、CMake 3.20+、C++17 编译器、OpenSSL 开发头文件及 nlohmann_json。缺少 json 时 CMake 会尝试下载，也可通过 FETCHCONTENT_SOURCE_DIR_NLOHMANN_JSON 指定本地源码。

```sh
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 3
export PYTHONPATH="$PWD/python"
cd apps/fruitsim_studio
python3 -m fruitsim_pipeline ring-trial --output-root runs --parent-id traced-05 --run-id trial-07 --radius-mm 7 --binary ../../build/apps/fruitsim_cli/fruitsim_cli
```

确认草稿时可以加 `--expected-sha` 和返回的 config_sha256，将预览绑定到父配置。追加 `--execute` 才创建新 Run。此后用「读取 Run」打开 trial-07。应用拒绝覆盖旧编号。确认运行中断时可用 Ctrl+C。已提交终态的 status.json 损坏时，在相同环境运行 `python3 -m fruitsim_pipeline repair-status runs/trial-07`。恢复只修复已提交的状态，无法从光子中途续算，失败或取消后须使用新编号。

## 复验和依赖

- `viewer/physical.mjs` 是 Node 和浏览器共用的原表读取器。`selection.mjs` 负责选择和身份，`analysis.js` 负责空间积分，`runs.mjs` 负责只读请求。教学页只通过 `bridge.js` 交换选择。
- `inputs/sha256.json` 固定教学输入。事件按 x、y、z、权重、区域编号保存。坐标单位为 0.0001 mm，权重单位为 0.000001，区域按内核事件原值保存。事件索引与原表编号一致，读取时逐条检查连续性。
- `npm test` 会从 HTML 反查全部内置记录，并运行错位和边界测试。浏览器脚本为 `navigation-test.cjs`、`browser.cjs`、`cases.cjs`、`ml-test.cjs`、`soak.cjs`、`run-test.cjs`、`continuity-test.cjs`。需要可解析的 Playwright 和 `/usr/bin/google-chrome`（也可设置 `CHROME_BIN`），最后两个按顺序运行，还需要随包样例及空闲本机端口 18763。
- 核算 ML 时安装项目 python/pyproject.toml 对应依赖。在此目录执行 `python3 -O ml/check_folds.py` 和 `python3 -O ml/replay.py`。公开的 v3 样例将本机运行目录缩写为相对目录 `math`，保留计算数据。复算会核对 v3 记录、折内 CARS 和离线预测，保留 PCA 分支。固定案例使用 120 × 51 数据。不同运行库可能有末位误差，不自动更新已锁定的输入摘要。此次复算使用 NumPy 2.4.4、SciPy 1.17.1、scikit-learn 1.8.0。
- 在上述 PYTHONPATH 和构建目录下，`python3 seeds.py` 会在已有 `traced-05` 和 `trial-08` 的基础上补算另外两对种子并核对三对物理 Run，`python3 cancel.py` 在临时目录中测试真实 Ctrl+C 取消。测试脚本不会修改父实验。
