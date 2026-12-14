Fruitsim Studio · 果实光学与光谱建模实验台

1. 解压整个 ZIP。只需课堂演示时，用支持 WebGL 2 的浏览器打开 static/index.html。
   内置的光子回放和算法课程可以离线使用。所有案例均为合成数据，不能据此预测真实果实糖度。

2. 要查看单独的实验记录（Run），请先安装 Python 3.11 或更高版本，无需安装第三方库。
   Windows 双击 start.cmd，或在本目录运行 py -3 serve.py
   macOS / Linux 在本目录运行 sh start.sh 或 python3 serve.py
   保持终端开启，访问 http://127.0.0.1:8080/ 。结束时按 Ctrl+C。
   端口占用时，在命令末尾添加 --port 8090 并改用 8090 访问。

3. 在页面上点「读取 Run」，输入以下编号之一，选择 900 nm。
   traced-05    5 mm，接收 45 条，点「载入接收轨迹」查看抽样保存的 4 条。
   ring-05      5 mm，同一读数，未保存接收轨迹。
   trial-08     8 mm，接收 13 条。与 traced-05 对比光环半径的影响。

4. 需要发布到静态网站时，仅上传 static 目录里的 index.html。
   自己的实验可用 python3 serve.py --runs-root /path/to/runs 打开。
   只读服务默认仅供本机访问。请勿把 runs 或解压目录整体设为网站根目录。
   重新模拟或训练模型需要另取源码。网页中的草稿命令适用于源码环境。

项目文档与源代码
https://github.com/rubbishbro/Optical-Fruit-Simulation
