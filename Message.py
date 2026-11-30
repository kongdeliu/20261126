"""FastAPI 聊天助手。

启动方式：
    uv run python Message.py

模型密钥从 CHAT_API_KEY 环境变量读取，不要把密钥写入源码。
"""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from langchain.messages import AIMessage, HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, Field, field_validator, model_validator


BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

DEFAULT_MODEL = "qwen4-max"
DEFAULT_BASE_URL = (
    "https://ws-jelu998ixkmlppkt.cn-beijing.maas.aliyuncs.com/"
    "compatible-mode/v1"
)
DEFAULT_SYSTEM_PROMPT = (
    "你是一个可靠、友善的 AI 聊天助手。请使用简洁清晰的中文回答，"
    "必要时可以给出步骤、示例或可执行的建议。不要编造不确定的信息。"
)

logger = logging.getLogger("chat_assistant")

app = FastAPI(
    title="AI 聊天助手",
    description="基于 LangChain 与 FastAPI 的聊天助手。",
    version="1.0.0",
)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


class ChatMessage(BaseModel):
    """浏览器发来的单条对话消息。"""

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=20_000)

    @field_validator("content")
    @classmethod
    def content_must_not_be_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("消息内容不能为空")
        return cleaned


class ChatRequest(BaseModel):
    """一轮聊天所需的完整上下文。"""

    messages: list[ChatMessage] = Field(min_length=1, max_length=40)

    @model_validator(mode="after")
    def last_message_must_come_from_user(self) -> "ChatRequest":
        if self.messages[-1].role != "user":
            raise ValueError("最后一条消息必须来自用户")
        return self


class ChatResponse(BaseModel):
    reply: str


def _get_api_key() -> str:
    """兼容常用环境变量名，避免把密钥写入代码。"""

    api_key = os.getenv("CHAT_API_KEY") or os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("未配置 CHAT_API_KEY 环境变量")
    return api_key


def _create_model() -> ChatOpenAI:
    return ChatOpenAI(
        model=os.getenv("CHAT_MODEL", DEFAULT_MODEL),
        api_key=_get_api_key(),
        base_url=os.getenv("CHAT_BASE_URL", DEFAULT_BASE_URL),
        timeout=60,
        max_retries=2,
        extra_body={"enable_thinking": False},
    )


def _to_langchain_messages(messages: list[ChatMessage]) -> list:
    system_prompt = os.getenv("CHAT_SYSTEM_PROMPT", DEFAULT_SYSTEM_PROMPT)
    history: list = [SystemMessage(content=system_prompt)]

    for message in messages:
        message_class = HumanMessage if message.role == "user" else AIMessage
        history.append(message_class(content=message.content))
    return history


@app.get("/", include_in_schema=False)
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/api/health")
async def health() -> dict[str, str | bool]:
    configured = bool(os.getenv("CHAT_API_KEY") or os.getenv("OPENAI_API_KEY"))
    return {
        "status": "ok",
        "configured": configured,
        "model": os.getenv("CHAT_MODEL", DEFAULT_MODEL),
    }


@app.post("/api/chat", response_model=ChatResponse)
async def chat(payload: ChatRequest) -> ChatResponse:
    try:
        model = _create_model()
    except RuntimeError as exc:
        raise HTTPException(
            status_code=503,
            detail="服务端尚未配置模型密钥，请设置 CHAT_API_KEY 后重启服务。",
        ) from exc

    try:
        result = await model.ainvoke(_to_langchain_messages(payload.messages))
        reply = result.text.strip()
    except Exception as exc:
        logger.exception("调用聊天模型失败")
        raise HTTPException(
            status_code=502,
            detail="模型服务暂时不可用，请稍后再试。",
        ) from exc

    if not reply:
        raise HTTPException(
            status_code=502,
            detail="模型没有返回有效内容，请重新发送消息。",
        )

    return ChatResponse(reply=reply)


if __name__ == "__main__":
    host = os.getenv("CHAT_HOST", "192.168.2.165")
    port = int(os.getenv("CHAT_PORT", "8000"))
    uvicorn.run(app, host=host, port=port)
