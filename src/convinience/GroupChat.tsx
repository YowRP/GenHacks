import { useEffect, useRef, useState } from "react";
import { MessageCircle, Send, Trash2, X } from "lucide-react";
import { sharedPost } from "./meetupApi";
import type { MeetupLink, GroupMessage } from "./meetupApi";
import "./group-chat.css";

const timestamp = new Intl.DateTimeFormat("en-SG",{hour:"numeric",minute:"2-digit",timeZone:"Asia/Singapore"});

function Conversation({link}: {link: MeetupLink}) {
  const [messages, setMessages] = useState<GroupMessage[]>();
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState("");
  const [offline, setOffline] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    if (pending) return;
    const controller = new AbortController();
    const poll = async () => {
      try {
        const data = await sharedPost("chat",link,controller.signal);
        if (!controller.signal.aborted) {setMessages(data.messages);setOffline(false);}
      } catch { if (!controller.signal.aborted) setOffline(true); }
    };
    void poll();
    const timer = setInterval(()=>{ if (!document.hidden) void poll(); },5000);
    return ()=>{controller.abort();clearInterval(timer);};
  },[link.id,link.token,pending]);
  const last = messages?.at(-1)?.id;
  useEffect(()=>{
    if (follow.current && list.current) list.current.scrollTop=list.current.scrollHeight;
  },[last]);
  async function update(action:{message:string} | {remove:number}) {
    if (pending) return;
    setPending(true);
    setProblem("");
    try {
      const data=await sharedPost("chat",{id:link.id,token:link.token,...action});
      if ("message" in action) {setDraft(""); follow.current=true;field.current?.focus();}
      setMessages(data.messages);
    } catch(e) {setProblem(e instanceof Error?e.message:"Couldn’t update chat.");}
    finally {setPending(false);}
  }
  return <>
    <p>Everyone with a meetup link can read this chat. Only the latest 60 messages are shown.</p>
    <div className="crew-log" ref={list} role="log" aria-label="Group messages"
      onScroll={e=>{const el=e.currentTarget;follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<60;}}>
      {!messages && !offline && <p>Loading chat…</p>}
      {messages?.length===0 && <div className="crew-empty"><MessageCircle size={42}/><strong>Get the group talking</strong>Share an idea or check who’s on the way.</div>}
      {messages?.map(m=><div key={m.id} className={"crew-entry"+(m.mine?" mine":"")}>
        <span className="crew-badge" aria-hidden="true" style={{background:["#ffd44b","#ffabc9","#a6ead7","#bdcbff","#ffb989","#efc2fa"][m.sender+1]}}>{m.name.slice(0,1).toUpperCase()}</span>
        <div><div className="crew-author"><b>{m.mine?"You":m.name}</b> {timestamp.format(m.sentAt)}
          {m.mine && <button type="button" disabled={pending} aria-label="Delete your message" onClick={()=>void update({remove:m.id})}><Trash2 size={15}/></button>}</div>
        <div className="crew-text">{m.message}</div></div>
      </div>)}
    </div>
    {offline && <p role="status">Can’t load this chat. Retrying…</p>}
    {problem && <p role="alert">{problem}</p>}
    <div className="crew-suggest">{["Count me in!","Any ideas?","On my way!"].map(t=><button type="button" key={t}
      disabled={pending} onClick={()=>{setDraft(t);field.current?.focus();}}>{t}</button>)}</div>
    <form onSubmit={e=>{e.preventDefault();if(draft.trim()) void update({message:draft.trim()});}}>
      <input ref={field} aria-label="Message the group" placeholder="Message the group…" value={draft} readOnly={pending} maxLength={360} onChange={e=>setDraft(e.target.value)}/>
      <button className="cv-btn-primary" aria-label="Send message" disabled={!draft.trim()||pending}><Send size={20}/></button>
    </form>
  </>;
}

export function GroupChat({link}: {link: MeetupLink}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="cv-btn-primary crew-trigger" aria-haspopup="dialog"
      onClick={()=>{setOpen(true);dialog.current?.showModal();}}><MessageCircle size={21}/> Chat</button>
    <dialog ref={dialog} aria-labelledby="crew-title" className="crew" onClose={()=>setOpen(false)}
      onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}>
      <div><header><h2 id="crew-title">Group chat</h2>
        <button aria-label="Close group chat" onClick={()=>dialog.current?.close()}><X/></button></header>
        {open && <Conversation link={link}/>}
      </div>
    </dialog>
  </>;
}
