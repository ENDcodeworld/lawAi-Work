// ==================== 法智通后端服务器（支持流式响应） ====================
// 功能：提供静态文件 + 调用DeepSeek API（流式） + 限流 + 跨域
// =====================================================================

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3000;

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
if (!DEEPSEEK_API_KEY) {
    console.error('❌ 错误：未设置 DEEPSEEK_API_KEY 环境变量');
    process.exit(1);
}

// ========== 中间件 ==========
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// 限流器
const limiter = rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: '请求过于频繁，请稍后再试' },
});
app.use('/api/chat', limiter);

// ========== 流式 API 路由 ==========
app.post('/api/chat', async (req, res) => {
    try {
        const { messages } = req.body;

        if (!messages || !Array.isArray(messages)) {
            return res.status(400).json({ error: '请求格式错误' });
        }

        console.log(`📨 收到流式请求，消息数: ${messages.length}`);

        // 设置 SSE 响应头
        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
        });

        // 调用 DeepSeek API（流式）
        const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${DEEPSEEK_API_KEY}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: messages,
                temperature: 0.7,
                max_tokens: 2000,
                stream: true,   // 开启流式
            }),
        });

        if (!response.ok) {
            // API 返回错误（非 2xx）
            const errorText = await response.text();
            console.error('DeepSeek API 错误:', response.status, errorText);
            res.write(`data: ${JSON.stringify({ error: `API 错误 ${response.status}` })}\n\n`);
            res.end();
            return;
        }

        // 将 DeepSeek 的流式响应直接转发给前端
        // DeepSeek 返回的是 Server-Sent Events 格式，每块以 "data: {...}\n\n" 形式
        // 我们只需原样转发，无需解析
        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            const chunk = decoder.decode(value, { stream: true });
            // 将 chunk 直接写入响应流
            res.write(chunk);
        }

        res.end();
        console.log('✅ 流式响应完成');
    } catch (error) {
        console.error('❌ 服务器内部错误:', error.message);
        // 如果已经发送了头部，则只能尝试写入错误事件并结束
        if (!res.headersSent) {
            res.status(500).json({ error: '服务器内部错误' });
        } else {
            res.write(`data: ${JSON.stringify({ error: '服务器内部错误' })}\n\n`);
            res.end();
        }
    }
});

// 健康检查
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: Date.now() });
});

app.listen(PORT, () => {
    console.log(`
  🚀 法智通后端（流式版）运行成功！
  🌐 访问地址: http://localhost:${PORT}
  `);
});