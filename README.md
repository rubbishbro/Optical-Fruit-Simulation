# Fruitsim · 果实光学与光谱建模实验台

[**在线体验**](https://rubbishbro.github.io/Optical-Fruit-Simulation/) · [**进入 ML 课堂**](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab) · [**下载离线版 HTML**](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest/download/Fruitsim-Studio.html) · [**下载部署包 ZIP**](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest/download/Fruitsim-Studio.zip) · [版本说明与校验文件](https://github.com/rubbishbro/Optical-Fruit-Simulation/releases/latest) · [实验手册](apps/fruitsim_studio/README.md) · [CLI reference](docs/cli.md)

**我们做 Fruitsim 的初衷，是让学生在课堂上看懂机器学习（ML）每一步是怎么算出来的。** 以一条光谱为例，老师可以暂停动画，把某个波长的读数代入公式。学生可以移动探针，观察这个读数如何影响主成分得分、波长筛选和最终预测。

[从算法教学开始](https://rubbishbro.github.io/Optical-Fruit-Simulation/#lab)，用同一批样本比较八条建模流程，先选模型，再揭示留出集结果。想弄清输入信号从哪里来，可以[追踪一个被探测器接收的光子](https://rubbishbro.github.io/Optical-Fruit-Simulation/#photon)，看看它经过了哪些组织、还剩多少权重。

![Fruitsim 装置预览，展示苹果、环形灯具、中央探测器和两种光环半径的探测光谱](docs/images/studio.png)

> **数据说明**　Blender 模型用于展示装置。内置光学实验由 C++ 蒙特卡洛内核在果皮、果肉双层球上计算。机器学习课程另用带合成标签的光谱数据。两组数据相互独立，不能用来判断真实苹果的可溶性固形物含量（SSC）。

## 选择使用方式

| 使用场景 | 需要什么 | 怎样打开 |
| --- | --- | --- |
| 在线课堂、分享给学生 | [打开在线实验台](https://rubbishbro.github.io/Optical-Fruit-Simulation/) | 无需安装或登录，浏览器直接运行内置实验和 13 节交互课程 |
| 无网教室、个人自学 | 单文件 HTML、支持 WebGL 2 的浏览器 | 下载后双击，内置模型、光谱、轨迹和课程均可离线使用 |
| 读取实验记录、对比样例 | ZIP、Python 3.11+ | 完整解压，启动下方的本地只读服务，无需安装 Python 第三方库 |
| 部署到静态网站 | ZIP 内的 `static/index.html` | 只上传此文件即可体验内置课程。读取外部实验需要本地 Run 服务 |
| 改变物理参数、重新训练 | [项目源码](https://github.com/rubbishbro/Optical-Fruit-Simulation) | 按下方源码说明构建需要的模块 |

### 启动本地实验台

在解压后的 `Fruitsim-Studio` 目录中，Windows 用户双击 `start.cmd`，macOS 或 Linux 用户运行 `sh start.sh`。打开 [http://127.0.0.1:8080/](http://127.0.0.1:8080/)，点「读取 Run」并输入下表中的编号。按 Ctrl+C 结束服务。

| Run ID | 光环半径 | 900 nm 下的接收结果 | 适合观察 |
| --- | ---: | --- | --- |
| `traced-05` | 5 mm | 45 个，抽样保存 4 条轨迹 | 点「载入接收轨迹」，区分接收总数与已保存轨迹数 |
| `ring-05` | 5 mm | 45 个，未保存接收轨迹 | 对照同一读数，观察仅有仪器表时能得到哪些信息 |
| `trial-08` | 8 mm | 13 个，抽样保存 4 条轨迹 | 与 `traced-05` 比较，观察改变光环半径后的读数 |

服务默认只监听本机。端口占用时运行 `python3 serve.py --port 8090`，Windows 可用 `py -3 serve.py --port 8090`。要读取自己的实验，加上 `--runs-root /path/to/runs`，指向包含多个 Run 的父目录。请勿将整个解压目录或 `runs/` 公开为静态网站。

## 实验一 · 一条轨迹如何影响探测光谱？

打开离线版的「光子轨迹」，选择 **5 mm、500 nm、光子 #114**。把进度拖到事件 15，此时光子刚进入果肉，径向深度为 1 mm。点击「同步查看二维投影」，对照入射、散射和出射事件。回到三维视图后，可以接着播放。

| 单个光子的事件与权重 | 多条接收轨迹的空间分布 |
| --- | --- |
| ![光子 114 在事件 15 进入果肉](docs/images/photon.png) | ![900 nm 下接收轨迹的加权光程体素和深度分组](docs/images/density.png) |

在 500 nm 这一组，20,000 个入射光子中有 60 个被接收。为什么图上的探测反射率是 **0.11127%**，而按个数算出的接收率是 **0.3%**？

每个光子到达探测器时的权重不同。把仪器表中所有接收光子的出射权重相加，得到约 22.255。除以发射总数，得到下式中的反射率。将它写成百分比，按仪器表的精度取舍后就是图上的 0.11127%。

$$
R_D(\lambda)=\frac{\sum_{i\in D(\lambda)}w_i}{N(\lambda)}
=\frac{22.2549502178}{20000}\approx 0.00111274751
$$

切换到「路径密度」，可以查看接收轨迹在各体素中的加权光程。载入抽样 Run 时，空间图只覆盖已保存的轨迹，仪器总量仍从完整的 `instrument.csv` 读取。

## 实验二 · 光谱处理能否改善每个批次的预测？

「算法教学」沿着六个阶段组织了 **13 节交互课程**。固定案例包含 120 个样本、51 个波长。前四批共 80 个样本用于校准，最后两批共 40 个样本留作评估。

| 阶段 | 可操作的内容 |
| --- | --- |
| 信号来源 | 从接收条件和出射权重推导探测反射率 |
| 数据准备 | 查看原始光谱、样本编号和按批次划分的校准集与留出集 |
| 光谱预处理 | 对比逐波长标准化、SG 局部多项式拟合与逐样本 SNV |
| 特征工程 | 用 PCA 查看主成分得分，用 CARS 跟踪候选波长和交叉验证误差 |
| 回归建模 | 分步查看 PLSR、MLR、SVR 和随机森林的预测过程 |
| 评估与对比 | 对八条流程逐折比较，锁定选择后查看留出误差 |

**先验算一个波长。** 在「特征工程 → PCA 主成分投影」选择样本 `SM-F00001`，把探针移到 840 nm。画面将 SNV 输入 0.7520 减去校准集均值 0.7323，得到 0.0197。继续播放可以看到载荷如何影响这一项对主成分得分的贡献。

![PCA 动画中的中心化光谱、校准集均值、载荷曲线与数值代入](docs/images/pca.png)

**再做一次盲选。** 进入「评估与对比 → 八条建模流程对比」，选 SG，切到「逐折」。相对原始光谱加 PLS，SG 的平均误差更低，但只在四折中的两折有所改善。先根据校准集做出选择，再点「锁定流程并揭示」，观察结论在留出批次上是否成立。

<details>
<summary>查看 SG 与原始光谱逐批对比的截图</summary>

![SG 在两个批次上降低误差，另外两个批次上增加误差](docs/images/compare.png)

</details>

## 从源码运行

下列命令在仓库根目录执行。浏览器端回放预计算记录，运行 Studio 无需编译物理内核，也无需安装 Unity、Blender 或 CUDA。

### 构建 Studio

使用 Node.js 22 和 npm。构建完成后直接打开 `apps/fruitsim_studio/static/index.html`。如需读取 Run，可把部署包的 `runs/` 放到 `apps/fruitsim_studio/` 下，再启动服务。

```bash
cd apps/fruitsim_studio
npm ci
npm run build
npm test
python3 serve.py
```

### 发布到 GitHub Pages

在仓库的 Settings → Pages 中把 Source 设为 GitHub Actions。[发布工作流](.github/workflows/pages.yml)在 `main` 的实验台源码或工作流变更后自动运行，也可以手动触发。它用 `npm run build -- --static` 构建，测试通过后只发布 `static/index.html`。在线版回放内置数据，隐藏依赖本地服务的「读取 Run」入口。制作带 Run 服务的部署包时请使用普通的 `npm run build`。

### 运行 CPU 光学模拟

需要 CMake 3.20+、C++17 编译器和 OpenSSL 开发头文件。缺少 nlohmann/json 3.11+ 时，CMake 会下载 3.12.0。

```bash
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel
ctest --test-dir build --output-on-failure
./build/apps/fruitsim_cli/fruitsim_cli run \
  --config configs/sphere_ring_detector.json --backend cpu \
  --photons 20000 --output results/ring
```

在 `results/ring/` 查看仪器表 `instrument.csv`、生效配置 `effective_config.json` 和清单 `manifest.json`。CLI 直接导出的目录与实验台读取的标准 Run 结构不同。要从已有 Run 改变光环半径并重新计算，请按[受控实验步骤](apps/fruitsim_studio/README.md#复制草稿和执行)操作。

### 运行 Python 建模示例

在独立的 Python 环境中生成合成数据并训练模型。此示例使用训练配置中的样本与模型组合，课程中的固定案例可按[复验说明](apps/fruitsim_studio/README.md#复验和依赖)单独核算。

```bash
python3 -m pip install ./python
fruitsim-ml generate-demo --samples 600 --seed 20260819 \
  --output data/synthetic/synthetic_golden_delicious_v1.csv
fruitsim-ml train --config configs/ml_train.json
```

### 制作自己的部署包

构建 Studio 和 CPU CLI 后，在仓库根目录运行 `python3 scripts/package_studio.py`。脚本在临时目录重新模拟三个 Run，校验登记文件，排除本机请求和执行日志，在 `out/release/` 输出 HTML、ZIP 和 `SHA256SUMS.txt`。GitHub 自动生成的 Source code 压缩包只包含源码。

## 文档与许可

- [Studio 实验手册](apps/fruitsim_studio/README.md) · [命令行、环半径扫描与 CUDA](docs/cli.md) · [学生快速实验](docs/quickstart.md)
- [模块边界](docs/architecture.md) · [光学计算链路](docs/TECHNICAL_CHAIN.md) · [统计果形和数据许可](docs/shape-model.md)
- [Python 分析与 CARS 复算](docs/refactor/06-python-analysis.md) · [Run 数据约定](docs/RUN_CONTRACT.md) · [任务恢复](docs/refactor/07-run-recovery.md)
- [工程指南](docs/GUIDE.md) · [CPU 与 ML 基线](docs/refactor/05-p1-verification.md) · [MIT 许可证](LICENSE)
