// These are standalone public documents. Keep the page and Print button usable
// without waiting for the application, and never start App's pool subscriptions.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPath, Router, type Navigator, type To } from 'react-router';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../src/firebase';
import { Header } from '../src/components/Header';
import { Footer } from '../src/components/Footer';
import { HelpProvider } from '../src/components/help/HelpPanel';
import { AuthModal } from '../src/components/modals/AuthModal';
import { ThemeProvider } from '../src/contexts/ThemeContext';
import { ToastProvider } from '../src/components/ui/Toast';
import { startGuideAnalytics } from '../src/analytics';
import { authService } from '../src/services/authService';
import { isSuperAdmin } from '../src/utils/auth';
import type { User } from '../src/types';

// A history-only push would change the address without loading the destination.
const href = (to: To) => typeof to === 'string' ? to : createPath(to);
const navigator: Navigator = {
    createHref: href,
    push: to => window.location.assign(href(to)),
    replace: to => window.location.replace(href(to)),
    go: delta => window.history.go(delta),
};

function SiteHeader() {
    const [user, setUser] = useState<User | null>(null);
    const [mode, setMode] = useState<'login' | 'register' | null>(null);

    useEffect(() => {
        // Read only the current user's profile. The app's normal login observer
        // also syncs profile fields, which a visit to a printable sheet must not do.
        let unsubscribeProfile: (() => void) | undefined;
        const unsubscribeAuth = onAuthStateChanged(auth, () => {
            unsubscribeProfile?.();
            const current = authService.getCurrentUser();
            setUser(current);
            if (!current) return;
            unsubscribeProfile = onSnapshot(doc(db, 'users', current.id), snapshot => {
                if (auth.currentUser?.uid !== current.id) return;
                const profile = snapshot.data();
                setUser({
                    ...current,
                    name: typeof profile?.name === 'string' && profile.name ? profile.name : current.name,
                    role: profile?.role ?? current.role,
                });
            }, () => {
                if (auth.currentUser?.uid === current.id) setUser(current);
            });
        });
        return () => { unsubscribeAuth(); unsubscribeProfile?.(); };
    }, []);

    return (
        <HelpProvider isAdmin={isSuperAdmin(user)}>
            <Header user={user} onOpenAuth={next => setMode(next ?? 'login')}
                onCreatePool={() => window.location.assign('/create-pool')}
                onLogout={async () => { await authService.logout(); window.location.assign('/'); }} />
            <AuthModal isOpen={mode !== null} initialMode={mode ?? 'login'}
                onClose={() => setMode(null)}
                onAuthenticated={result => {
                    if (result?.isNewUser) window.location.assign('/participant');
                }} />
        </HelpProvider>
    );
}

startGuideAnalytics();
const location = window.location;
createRoot(document.getElementById('site-header')!).render(
    <Router location={location} navigator={navigator}>
        <ThemeProvider><ToastProvider><SiteHeader /></ToastProvider></ThemeProvider>
    </Router>,
);
// The production build already contains the server-rendered Footer. Vite dev
// serves public HTML verbatim, so mount the same component there too.
const footer = document.getElementById('site-footer');
if (footer && !footer.querySelector('footer')) {
    createRoot(footer).render(<Router location={location} navigator={navigator}><Footer /></Router>);
}
