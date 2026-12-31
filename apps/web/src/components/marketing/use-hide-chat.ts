'use client'

import { useEffect } from 'react'

// The chat button would sit on top of the overlay, so it steps aside while one is showing. The widget
// locks its own look with important inline styles, so it is switched off on the element itself.
export function useHideChat(on: boolean) {
  useEffect(() => {
    if (!on) return
    const chat = () => document.getElementById('hubyardz-chat')
    const hide = () => chat()?.style.setProperty('display', 'none', 'important')
    hide()
    const t = setInterval(hide, 300)   // the widget can arrive after the overlay
    return () => { clearInterval(t); chat()?.style.removeProperty('display') }
  }, [on])
}
