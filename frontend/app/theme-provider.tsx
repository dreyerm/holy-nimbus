"use client";

import { createContext, useContext, useState, useEffect } from 'react';

export type Theme = 'midnight' | 'aurora' | 'ember' | 'forest' | 'snow';

export const THEMES: { id: Theme; name: string; bg: string; grad: string; glass: string }[] = [
    {
        id: 'midnight',
        name: 'Midnight',
        bg: '#020917',
        grad: 'linear-gradient(135deg, #020917 0%, #0a1a3a 100%)',
        glass: 'rgba(10,18,52,0.55)',
    },
    {
        id: 'aurora',
        name: 'Aurora',
        bg: '#050212',
        grad: 'linear-gradient(135deg, #050212 0%, #1a0a40 50%, #041a1a 100%)',
        glass: 'rgba(37,15,85,0.60)',
    },
    {
        id: 'ember',
        name: 'Ember',
        bg: '#0c0602',
        grad: 'linear-gradient(135deg, #0c0602 0%, #2a0e04 100%)',
        glass: 'rgba(40,18,5,0.65)',
    },
    {
        id: 'forest',
        name: 'Forest',
        bg: '#020a04',
        grad: 'linear-gradient(135deg, #020a04 0%, #071c0b 100%)',
        glass: 'rgba(5,28,12,0.65)',
    },
    {
        id: 'snow',
        name: 'Snow',
        bg: '#f1f5f9',
        grad: 'linear-gradient(135deg, #f1f5f9 0%, #e8f0fe 100%)',
        glass: 'rgba(255,255,255,0.80)',
    },
];

interface ThemeContextValue {
    theme: Theme;
    setTheme: (t: Theme) => void;
    colorfulIcons: boolean;
    setColorfulIcons: (v: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
    theme: 'midnight',
    setTheme: () => {},
    colorfulIcons: true,
    setColorfulIcons: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const [theme, setThemeState] = useState<Theme>('midnight');
    const [colorfulIcons, setColorfulIconsState] = useState(true);

    useEffect(() => {
        const stored = localStorage.getItem('hc-theme') as Theme | null;
        if (stored && THEMES.some(t => t.id === stored)) {
            setThemeState(stored);
        }
        const storedIcons = localStorage.getItem('hc-colorful-icons');
        if (storedIcons !== null) setColorfulIconsState(storedIcons !== 'false');
    }, []);

    const setTheme = (t: Theme) => {
        setThemeState(t);
        localStorage.setItem('hc-theme', t);
        document.documentElement.setAttribute('data-theme', t);
    };

    const setColorfulIcons = (v: boolean) => {
        setColorfulIconsState(v);
        localStorage.setItem('hc-colorful-icons', String(v));
    };

    return (
        <ThemeContext.Provider value={{ theme, setTheme, colorfulIcons, setColorfulIcons }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    return useContext(ThemeContext);
}
