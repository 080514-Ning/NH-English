# NH English

> **开源、极简、桌面与手机全端流畅的六级 / 雅思 / 跨学科学术英语工作台**  
> *An open-source, responsive CET-6, IELTS 7.5+, and cross-disciplinary academic English studio.*

---

## 🎯 四步闭环与对应提升的能力

| 步骤 | 训练动作 | 核心提升的能力 | 对应考试与科研痛点 |
| :--- | :--- | :--- | :--- |
| **01 精听跟读** | 免费英/美/澳神经网络语音（`edge-tts` 缓存）· 0.75x~1.25x · **可逆盲听**（点开看原文，再点恢复盲听）→ 挖空听写 → 连读弱读提示 → 跟读录音对比 | **听力辨音 + 口语语流节奏** | 解决六级/雅思听力“看着认识、听着反应不过来”、学术讲座漏听实词与中式平调 |
| **02 精读拆句** | 纸墨衬线阅读 · 点击句子展开主干、从句结构与连读提示 · **正文自由划词/划短语悬浮入卡**（支持 AI 自动释义并带原句入卡） | **长难句解析速度 + 精准学术词汇** | 解决六级/雅思长难句卡壳、英文原版论文读得慢、自由积累心仪表达的需求 |
| **03 精炼输出** | 2~3 句微写作或口语转写 · AI 揪出 Chinglish + **自然流畅 / 雅思 7.5+ / 学术论文级**三档改写 + 母语级参考示范 | **去中式表达 + 书面/学术表达力** | 解决雅思写作卡在 6.0、英文论文摘要中式直译、好词用不出来的痛点 |
| **04 卡片复习** | SM-2 遗忘曲线调度 · 电脑快捷键翻卡 + 手机触屏单手复习 · 一键导出 Anki `.tsv` | **语境化长期记忆留存** | 把亲手划选和改写沉淀的表达固化进主动语库，摆脱孤立背词 |

---

## ✨ 核心亮点

- **桌面 + 手机完整网页体验**：手机端不仅能刷卡片，同样可以滑出书架目录**选论文、筛难度与学科、调 AI 话题寻源、精听、划词入卡与微写作**。
- **清晰量化的文本与词汇难度画像**：每篇自动标注 **Lv.1（B2 六级打底）～ Lv.4（C1+ 雅思 7.5+ / 学术期刊）** 难度阶梯、总词数、平均句长、高阶长词占比与核心词预览，支持按难度和学科筛选。
- **✦ AI 话题自动寻源**：填入 DeepSeek（或任意免费 OpenAI 兼容接口）API Key 后，输入任意中英文话题与目标难度，后端自动检索 **Crossref / arXiv / OpenAlex** 真实英文论文摘要，由 AI 提炼为完整四步精读短文并附真实出处。
- **可收起书架 + 纸墨双主题**：桌面端一键收起左侧目录进入沉浸心流，暖米白纸感与深炭护眼暗夜自由切换，左下角附极简「今夜节律便签」。
- **内置 43 篇开箱即用素材**：**24 篇 2016–2025 近十年六级高频真题题材** + **16 篇雅思高频学术题材** + **3 篇跨学科学术示例**（CS/AI、生命医学、经济金融），其余细分专业随时由「✦ AI 话题寻源」自动检索真实论文生成。
- **精读正文划词即译 + 预览后入卡**：划选正文任意单词或短语时，立即弹出释义卡片（含音标、语境中文释义与学术用法，本地缓存免重复消耗额度），看懂加深记忆后再决定一键入卡或编辑入卡。
- **专项「✎ 写译精批台」（雅思写作 / 六级写作 / 六级翻译）**：内置 17 道高频精选真题风练手题且支持粘贴任意原题；按雅思官方四维（TR/CC/LR/GRA）或六级 15 分制逐项打分、逐句揪出中式表达，提供双档范文对照并一键存卡。

---

## 🚀 本地运行（3 分钟上手）

```bash
git clone https://github.com/080514-Ning/NH-English.git
cd NH-English
pip install -r requirements.txt
```

- **Windows**：双击 `start.bat`（自动创建 `.env` 并打开 `http://127.0.0.1:8765`）
- **macOS / Linux**：`chmod +x start.sh && ./start.sh`
- **命令行启动**：`python -m uvicorn backend.main:app --host 0.0.0.0 --port 8765`

打开右上角 **「设置」**，默认支持 **DeepSeek 官方 API**（`deepseek-chat`），同时内置 **硅基流动 SiliconFlow**、**OpenRouter 免费端点**、**阿里云百炼** 与 **自定义 / 高校免费接口**（填入 Key 后点击「测试 API 连通性」即可）。

---

## ☁️ Render 一键云端部署（手机扫码运行完整网页）

仓库已内置 `Dockerfile`、`.dockerignore` 与 `render.yaml`，上传 GitHub 后可直接免费部署到 **Render**，获得长期公网 HTTPS 网址（生成二维码后手机扫码即可畅用全部功能，且 HTTPS 下手机端同样支持录音与语音转写）：

1. 将本项目推送到你的 GitHub 仓库（`.gitignore` 已严格屏蔽 `.env` 与本地 `data/` 目录，**切勿提交真实 API Key**）；
2. 登录 [Render](https://render.com/) → **New +** → **Blueprint**（或 **Web Service**），关联你的 GitHub 仓库；
3. Render 会自动识别 `render.yaml` 与 `Dockerfile`，在环境变量中填入：
   - `LLM_PROVIDER`：`deepseek`（或其他 OpenAI 兼容平台）
   - `LLM_BASE_URL`：`https://api.deepseek.com`
   - `LLM_MODEL`：`deepseek-chat`
   - `LLM_API_KEY`：你的 API Key（也可部署后直接在网页【设置】中填写）
4. 部署完成后复制 Render 提供的 `https://xxx.onrender.com` 链接生成二维码，手机浏览器随时打开即用。

> **小提示**：Render 免费套餐使用临时磁盘（服务休眠重启后容器内 SQLite 会重置），建议定期在「04 卡片复习」点击 **「导出 Anki (.tsv)」** 备份卡片，或在 Render 上挂载 Persistent Disk。

---

## 🗂️ 项目结构

```text
NH English/
├── README.md
├── LICENSE                       # MIT License
├── Dockerfile                    # Docker / Render 云端镜像构建
├── .dockerignore
├── render.yaml                   # Render Blueprint 一键部署配置
├── .gitignore                    # 严格屏蔽 .env 与本地 data/ 数据
├── .env.example                  # DeepSeek 环境变量模板
├── requirements.txt
├── start.bat / start.sh
├── backend/
│   ├── config.py                 # DeepSeek / 免费接口预设、音色与多学科配置
│   ├── difficulty_utils.py       # 客观难度分层 (Lv.1~4)、句长与高阶词占比计算
│   ├── research_service.py       # Crossref / arXiv / OpenAlex 三级免费学术检索
│   ├── database.py               # SQLite 持久化与 SM-2 调度
│   ├── tts_service.py            # 免费 edge-tts 神经网络语音与本地缓存
│   ├── llm_service.py            # 拆句、划词释义、Chinglish 精批与话题自动生成
│   ├── seed_passages_exam.py     # 内置 14 篇雅思与六级精读素材（含母语级范例）
│   ├── seed_passages_academic.py # 内置 6 篇跨学科学术导读（含母语级范例）
│   ├── seed_data.py
│   └── main.py                   # FastAPI 接口与前端服务
├── frontend/
│   ├── index.html                # 桌面与手机自适应完整单页应用
│   ├── styles.css                # Paper & Ink 双主题杂志排版样式
│   └── app.js                    # 可逆盲听、自由划词入卡、四步闭环与 SM-2 交互
└── data/                         # 运行时本地数据（已 gitignore）
```

## 📄 License

[MIT License](LICENSE)
