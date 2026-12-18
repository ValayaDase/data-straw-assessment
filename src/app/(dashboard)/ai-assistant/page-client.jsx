"use client";

import { useEffect, useState } from "react";
import { ArrowUp, Bot, Check, LoaderCircle, Sparkles, UserRound } from "lucide-react";
import { useAppData } from "@/components/app-provider";
import { PageHeader } from "@/components/ui/page-header";

export default function AssistantPage() {
  const { data } = useAppData();
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [conversations, setConversations] = useState([]);
  const [aiConfigured, setAiConfigured] = useState(true);
  const suggestions = [
    "Where are the biggest coverage gaps?",
    "Summarize the current roster health",
    data.processes[0] ? `Who can cover ${data.processes[0].name} tomorrow?` : "Who is available tomorrow?",
  ];

  useEffect(() => {
    fetch("/api/assistant")
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Assistant history could not be loaded.");
        setConversations(result.conversations);
      })
      .catch((requestError) => setError(requestError.message));
    fetch("/api/configuration", { cache: "no-store" })
      .then((response) => response.json())
      .then((result) => setAiConfigured(Boolean(result.aiConfigured)))
      .catch(() => setAiConfigured(false));
  }, []);

  async function openConversation(id) {
    const response = await fetch(`/api/assistant?conversationId=${encodeURIComponent(id)}`);
    const result = await response.json();
    if (response.ok) {
      setConversationId(id);
      setMessages(result.messages);
      setError("");
    }
  }

  function startNewConversation() {
    setConversationId("");
    setMessages([]);
    setError("");
  }

  async function ask(value) {
    const text = value.trim();
    if (!text || busy) return;
    setMessages((current) => [...current, { role: "user", text }]);
    setQuestion("");
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          ...(conversationId ? { conversationId } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "The assistant could not answer.");
      setConversationId(result.conversationId);
      setConversations((current) => [
        { id: result.conversationId, title: text.slice(0, 100), updatedAt: new Date().toISOString() },
        ...current.filter((item) => item.id !== result.conversationId),
      ].slice(0, 12));
      setMessages((current) => [...current, { role: "assistant", text: result.answer }]);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <PageHeader eyebrow="PLANNING" title="AI operations assistant" description="Ask questions about coverage and get resource suggestions based on roster rules." />
      <div className="assistant-layout"><section className="panel assistant-chat"><div className="assistant-top"><span className="assistant-avatar"><Bot size={18}/></span><div><strong>Roster planning assistant</strong><small><i/> Connected to your workspace data</small></div><button className="assistant-new" onClick={startNewConversation}>New chat</button><span className="assistant-secure"><Check size={13}/> Read-only tools</span></div><div className="chat-history">{messages.length===0?<div className="assistant-welcome"><span className="welcome-sparkle"><Sparkles size={20}/></span><h2>What would you like to know?</h2><p>I can review roster coverage, explain conflicts, and find eligible backup resources.</p><div className="suggestion-list">{suggestions.map((suggestion)=><button key={suggestion} onClick={()=>ask(suggestion)}>{suggestion}<ArrowUp size={14}/></button>)}</div></div>:messages.map((message,index)=><div className={`chat-message ${message.role}`} key={`${message.role}-${index}`}><span className="message-avatar">{message.role==="assistant"?<Bot size={15}/>:<UserRound size={14}/>}</span><p>{message.text}</p></div>)}{busy&&<div className="chat-message assistant"><span className="message-avatar"><Bot size={15}/></span><p><LoaderCircle className="spinner" size={16}/> Checking roster data…</p></div>}</div>{!aiConfigured&&<div className="assistant-error">Gemini is not configured. Add GEMINI_API_KEY to the server environment.</div>}{error&&<div className="assistant-error">{error}</div>}<form className="chat-composer" onSubmit={(event)=>{event.preventDefault();ask(question);}}><input value={question} onChange={(event)=>setQuestion(event.target.value)} placeholder="Ask about your roster..." disabled={busy||!aiConfigured}/><button className="send-button" type="submit" disabled={busy||!aiConfigured||!question.trim()} aria-label="Send question"><ArrowUp size={17}/></button></form><p className="assistant-footnote">AI suggestions are advisory. Scheduling rules and manager approvals stay in control.</p></section><aside className="assistant-side"><section className="panel assistant-context"><h3>Current workspace</h3><div><span>Team members</span><strong>{data.employees.length}</strong></div><div><span>Active brands</span><strong>{data.brands.length}</strong></div><div><span>Roster status</span><strong>{data.roster.status}</strong></div><div><span>Assignments</span><strong>{data.roster.entries.length}</strong></div></section><section className="panel assistant-context"><h3>Recent chats</h3>{conversations.length?conversations.map((conversation)=><button className="conversation-link" key={conversation.id} onClick={()=>openConversation(conversation.id)}>{conversation.title||"Roster question"}</button>):<p className="context-note">Saved chats will appear here.</p>}</section><section className="panel assistant-context"><h3>Things you can ask</h3><ul><li>Find an eligible replacement for a shift</li><li>Explain why a coverage gap exists</li><li>Summarize workload by process</li><li>Compare availability and requirements</li></ul></section></aside></div>
  </>;
}
