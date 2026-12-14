export const FIT_SCRIPT = `{let d=document.documentElement,f=()=>{let w=window.innerWidth,h=window.innerHeight,p=w<700||h<500,b=h<500&&w>=560,s=d.style;s.setProperty("--fit",String(p?1:Math.min(w/1440,h/900)));s.setProperty("--win-w",String(b?Math.round(w*0.4):w));s.setProperty("--win-h",String(b?h:Math.round(Math.min(w*0.68,h*0.31))));d.toggleAttribute("data-phone",p)};f();window.addEventListener("resize",f);new window.ResizeObserver(f).observe(d)}`;

export const FIT_SCRIPT_HASH =
  "'sha256-W1JTP93UXXx4Q6Xn42x8/hRs5/tBDIgh5Uob37S58Sc='";
