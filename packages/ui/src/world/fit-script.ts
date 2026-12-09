export const FIT_SCRIPT = `{let d=document.documentElement,f=()=>{let w=window.innerWidth,p=w<700;d.style.setProperty("--fit",String(p?Math.min(w/390,1.0206):Math.min(w/1440,window.innerHeight/900)));d.toggleAttribute("data-phone",p)};f();window.addEventListener("resize",f)}`;

export const FIT_SCRIPT_HASH =
  "'sha256-XNYfWRxKYnFoDXAjTVEbYxeU/Eo26XLxcNe938tR4f4='";
