import { useEffect, useState } from 'react';
import { getMyAccount, getNotifications, logout } from './services/api';
import './App.css';

function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('recettepay_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [account, setAccount] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [activePage, setActivePage] = useState('Dashboard');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || !localStorage.getItem('recettepay_token')) return;

    Promise.all([getMyAccount(), getNotifications()])
      .then(([accountData, notificationData]) => {
        setAccount(accountData);
        setNotifications(notificationData.notifications || []);
      })
      .catch((err) => setError(err.message));
  }, [user]);

  function handleLogout() {
    logout();
    localStorage.removeItem('recettepay_user');
    setUser(null);
  }

  if (!user) {
    return (
      <div className="login-page">
        <div className="login-card">
          <h1>RecettePay</h1>
          <p>Please sign in to access your dashboard.</p>
        </div>
      </div>
    );
  }

  const displayUser = account || user;

  const menu = ['Dashboard', 'Payments', 'Contracts', 'Vehicles', 'Notifications'];

  return (
    <div className="app">
      <aside className="sidebar">
        <h2>RecettePay</h2>
        <p>Transport Payment Platform</p>

        <nav>
          {menu.map((item) => (
            <a
              key={item}
              href="#"
              className={activePage === item ? 'active' : ''}
              onClick={(e) => {
                e.preventDefault();
                setActivePage(item);
              }}
            >
              {item}
            </a>
          ))}
        </nav>

        <button className="logout" onClick={handleLogout}>Logout</button>
      </aside>

      <main className="main">
        <header>
          <div>
            <h1>{activePage}</h1>
            <p>Welcome back, {displayUser.fullName}</p>
          </div>
          <span className="badge">{displayUser.role}</span>
        </header>

        {error && <p className="error">{error}</p>}

        {activePage === 'Dashboard' && (
          <>
            <section className="welcome-card">
              <h2>Welcome to RecettePay</h2>
              <p>Your transport payment management platform.</p>
              <p>Phone: {displayUser.phone}</p>
              <p>City: {displayUser.city || 'Not specified'}</p>
            </section>

            <section className="stats">
              <div className="stat-card">
                <h3>Account</h3>
                <p>{account ? 'Connected' : 'Waiting'}</p>
              </div>
              <div className="stat-card">
                <h3>Role</h3>
                <p>{displayUser.role}</p>
              </div>
              <div className="stat-card">
                <h3>Notifications</h3>
                <p>{notifications.length}</p>
              </div>
              <div className="stat-card">
                <h3>API Gateway</h3>
                <p>Port 8080</p>
              </div>
            </section>
          </>
        )}

        {activePage === 'Payments' && (
          <section className="welcome-card">
            <h2>Payment Management</h2>
            <p>View and manage transport payments.</p>
            <div className="stats">
              <div className="stat-card">
                <h3>Total Payments</h3>
                <p>--</p>
              </div>
              <div className="stat-card">
                <h3>Completed</h3>
                <p>--</p>
              </div>
              <div className="stat-card">
                <h3>Pending</h3>
                <p>--</p>
              </div>
              <div className="stat-card">
                <h3>Disputed</h3>
                <p>--</p>
              </div>
            </div>
            <p>Payment API integration pending.</p>
          </section>
        )}

        {activePage === 'Contracts' && (
          <section className="welcome-card">
            <h2>Contract Management</h2>
            <p>Manage transport contracts and agreements.</p>
            <p>Contract API integration pending.</p>
          </section>
        )}

        {activePage === 'Vehicles' && (
          <section className="welcome-card">
            <h2>Vehicle Management</h2>
            <p>View and manage registered vehicles.</p>
            <p>Vehicle API integration pending.</p>
          </section>
        )}

        {activePage === 'Notifications' && (
          <section className="welcome-card">
            <h2>Notifications</h2>
            {notifications.length === 0 ? (
              <p>No notifications available.</p>
            ) : (
              notifications.map((item) => (
                <div className="notification" key={item.id}>
                  <strong>{item.eventType || 'Notification'}</strong>
                  <p>{item.message}</p>
                  <small>{item.createdAt}</small>
                </div>
              ))
            )}
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
