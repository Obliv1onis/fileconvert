import { createContext } from 'preact'
import { useContext, useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks'
import { translate } from '../shared/messages.mjs'

const Language = createContext(null)
const preference = 'qz-language'
const normalize = value => value === 'zh' ? 'zh' : 'en'

function initialLanguage() {
  try { return normalize(localStorage.getItem(preference)) }
  catch { return 'en' }
}

export function LanguageProvider({children}) {
  const [language,setLanguage] = useState(initialLanguage)
  useLayoutEffect(()=>{
    document.documentElement.lang = language === 'zh' ? 'zh-CN' : 'en'
  },[language])
  useEffect(()=>{
    const sync = event => {
      if (event.key === preference) setLanguage(normalize(event.newValue))
    }
    window.addEventListener('storage',sync)
    return ()=>window.removeEventListener('storage',sync)
  },[])
  const value = useMemo(()=>({
    language,
    t: (key,values) => translate(language,key,values),
    toggleLanguage() {
      const next = language === 'zh' ? 'en' : 'zh'
      setLanguage(next)
      try { localStorage.setItem(preference,next) } catch { /* Storage can be disabled. */ }
    }
  }),[language])
  return <Language.Provider value={value}>{children}</Language.Provider>
}

export const useLanguage = () => useContext(Language)
