import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import api from '../services/api';

export const DEFAULT_LOGO='/brand-logo.png';
export const DEFAULT_WATERMARK='/sidebar-watermark.webp';
const BrandingContext=createContext({logo:DEFAULT_LOGO,watermark:DEFAULT_WATERMARK,refresh:async()=>{}});
export function BrandingProvider({children}){
  const [logo,setLogo]=useState(DEFAULT_LOGO),[watermark,setWatermark]=useState(DEFAULT_WATERMARK);
  const refresh=useCallback(async()=>{
    const [l,w]=await Promise.allSettled([api.get('/auth/login-branding',{timeout:8000}),api.get('/auth/sidebar-watermark',{timeout:8000})]);
    if(l.status==='fulfilled')setLogo(l.value.data.logo||DEFAULT_LOGO);
    if(w.status==='fulfilled')setWatermark(w.value.data.watermark||DEFAULT_WATERMARK);
  },[]);
  useEffect(()=>{void refresh();const update=()=>void refresh();window.addEventListener('focus',update);return()=>window.removeEventListener('focus',update);},[refresh]);
  useEffect(()=>{const link=document.querySelector('link[rel="icon"]');if(link)link.href=logo;},[logo]);
  return <BrandingContext.Provider value={{logo,watermark,refresh}}>{children}</BrandingContext.Provider>;
}
export const useBranding=()=>useContext(BrandingContext);
export function BrandLogo(props){const {logo}=useBranding();return <img {...props} src={logo} onError={e=>{if(e.currentTarget.getAttribute('src')!==DEFAULT_LOGO)e.currentTarget.src=DEFAULT_LOGO;}}/>;}
