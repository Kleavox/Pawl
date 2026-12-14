import { NAV_HOLD, NAV_HOLD_ALLOW, NAV_HOLD_RELEASE } from "../motion";

export const CONSENT_SCRIPT = `{let f=document.getElementById("consent"),d=document.documentElement;f.querySelector("[autofocus]").focus({preventScroll:true});f.addEventListener("submit",e=>{let v=e.submitter&&e.submitter.value;if(v!=="allow"&&v!=="deny")return;e.preventDefault();if(d.dataset.decision)return;d.dataset.decision=v;setTimeout(()=>{let i=document.createElement("input");i.type="hidden";i.name="decision";i.value=v;f.append(i);f.submit()},v==="allow"?${NAV_HOLD_ALLOW}:${NAV_HOLD})})}`;

export const CONSENT_SCRIPT_HASH =
  "'sha256-kXaq6IN9j8YIC1wnpPoda1hK/dTJW3Rc05Yy2BhvWHo='";

export const RELEASE_SCRIPT = `{let m=document.querySelector('meta[http-equiv="refresh"]'),u=m&&/;\\s*url=(https?:.+)$/i.exec(m.content);if(u)setTimeout(()=>location.assign(u[1]),${NAV_HOLD_RELEASE})}`;

export const RELEASE_SCRIPT_HASH =
  "'sha256-hqQbHXbZ6rKnrvMMAJnxzIqMrY9uOsIpseCNFM5Xizc='";

export const COPY_SCRIPT = `{let b=document.querySelector("[data-copy]");if(b){b.parentElement.hidden=false;b.addEventListener("click",()=>{navigator.clipboard.writeText(b.dataset.copy).then(()=>{b.firstChild.textContent="Copied"},()=>{})})}}`;

export const COPY_SCRIPT_HASH =
  "'sha256-bboVyVRKDVsljLWxI99IzrQrxgbuzjN0tBozSIVXV8g='";
