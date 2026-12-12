"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { AuthService, getDashboardPath } from "@/services/auth.service";

import PublicHeader from "./PublicHeader";
import Taxi from "./Taxi";
import styles from "./login.module.css";

export default function LoginPage() {
  const [dark, setDark] = useState(false);

  return (
    <div className={styles.page} data-dark={dark}>
      <PublicHeader current="/login" />
      <main className={styles.content} aria-label="Вход в систему АТЭУХ">
        <LoginForm />
        <Taxi dark={dark} onTheme={setDark} />
      </main>
    </div>
  );
}

function LoginForm() {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!login.trim() || !password) {
      setErrorMessage("Введите логин и пароль");
      return;
    }

    setIsLoading(true);
    setErrorMessage("");

    try {
      const session = await AuthService.login(login, password);
      const dashboardPath = getDashboardPath(session.role);

      if (!dashboardPath) {
        throw new Error("Для пользователя не настроена роль");
      }

      window.location.assign(dashboardPath);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Произошла ошибка при входе. Попробуйте позже.",
      );
      setIsLoading(false);
    }
  };

  return (
    <form onSubmit={handleLogin} className={styles.form} aria-label="Форма входа">
      <input
        id="login"
        name="login"
        type="text"
        autoComplete="username"
        value={login}
        onChange={(event) => setLogin(event.target.value)}
        placeholder="Введите логин"
        aria-label="Логин"
        disabled={isLoading}
      />

      <div className={styles.password}>
        <input
          id="password"
          name="password"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="Пароль"
          aria-label="Пароль"
          disabled={isLoading}
        />
        <button
          type="button"
          className={styles.reveal}
          onClick={() => setShowPassword((visible) => !visible)}
          aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
          aria-pressed={showPassword}
          disabled={isLoading}
        >
          {showPassword ? <Eye size={20} /> : <EyeOff size={20} />}
        </button>
      </div>

      {errorMessage && (
        <div className={styles.error} role="alert">
          {errorMessage}
        </div>
      )}

      <button type="submit" className={styles.submit} disabled={isLoading}>
        {isLoading ? "Входим…" : "Войти"}
      </button>
    </form>
  );
}
