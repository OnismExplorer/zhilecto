import { buttonClass } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { GithubMark } from "@/components/ui/github-mark";
import { NativeButton } from "@/features/miniprogram/components/native-button";
import type { AuthStageData } from "../stage";
import { SwitchLink } from "./auth-stage";
import { LoginForm } from "./login-form";
import { RegisterForm } from "./register-form";

const linkClass = "ml-1 font-medium text-pine hover:underline";

function Heading({ title, lead }: { title: string; lead: string }) {
  return (
    <div className="mb-10 flex flex-col items-center text-center lg:items-start lg:text-left">
      <h1 className="text-title font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-body text-ink-3">{lead}</p>
    </div>
  );
}

function Or() {
  return (
    <div className="my-6 flex items-center gap-3 text-xs text-ink-3" aria-hidden="true">
      <span className="h-px flex-1 bg-line" />或<span className="h-px flex-1 bg-line" />
    </div>
  );
}

export function LoginPane({ d }: { d: AuthStageData }) {
  return (
    <>
      <Heading title="欢迎回来" lead={d.publicSite ? "登录你的题库，继续今天的复习。" : "登录你的私人题库，继续今天的复习。"} />
      {d.maintenance && (
        <Alert tone="warning" title="站点维护中" className="mb-5">
          可以登录浏览，暂时不能保存修改，也不能注册新账号。{d.maintenance.message}
        </Alert>
      )}
      {d.githubError && (
        <Alert tone="error" className="mb-5">
          {d.githubError}
        </Alert>
      )}
      {d.deleted && (
        <p role="status" className="mb-4 rounded-xl bg-paper-2 px-3 py-2 text-sm text-ink-2">
          账号及其中的全部内容已删除。
        </p>
      )}
      <LoginForm next={d.next} expired={d.expired} />
      {d.wechat && (
        <div>
          <Or />
          <NativeButton page="/pages/login/index" params={{ mode: "wechat", next: d.next }} replace size="lg" className="w-full">
            微信快捷登录
          </NativeButton>
          <p className="mt-2 text-center text-meta text-ink-3">首次使用请先用邮箱登录，在「账号与安全」中绑定微信。</p>
        </div>
      )}
      {d.github && (
        <div>
          <Or />
          <a href={d.githubHref} className={buttonClass("secondary", "lg", "w-full")}>
            <GithubMark className="size-[18px]" />
            {d.github.label}
          </a>
        </div>
      )}
      {d.signupOpen && (
        <p className="mt-6 text-center text-sm text-ink-3">
          还没有账号？
          <SwitchLink href={d.registerHref} className={linkClass}>
            注册
          </SwitchLink>
        </p>
      )}
      {d.signupNote && <p className="mt-10 text-center text-meta leading-relaxed text-ink-3 lg:text-left">{d.signupNote}</p>}
    </>
  );
}

export function RegisterPane({ d }: { d: AuthStageData }) {
  if (!d.signupOpen) {
    return (
      <>
        <Heading title={d.maintenance ? "站点维护中" : d.refusal ? "邀请链接不可用" : "暂不开放注册"} lead={d.maintenance ? `暂时不能注册新账号，请稍后再来。${d.maintenance.message}` : d.refusal ?? "此站点为私人部署，账号由管理员创建。收到邀请链接的，请直接打开那条链接注册。"} />
        <SwitchLink href={d.loginHref} className={buttonClass("primary", "lg", "w-full")}>
          返回登录
        </SwitchLink>
      </>
    );
  }
  return (
    <>
      <Heading
        title={d.invite ? "接受邀请" : "创建账号"}
        lead={d.invite ? "管理员邀请你加入知拾。注册后即可整理自己的题库与知识笔记。" : "整理自己的题库与知识笔记，碎片时间完成一次短练习。"}
      />
      <RegisterForm next={d.next} invite={d.invite} confirm={d.mail} />
      <p className="mt-6 text-center text-sm text-ink-3">
        已有账号？
        <SwitchLink href={d.loginHref} className={linkClass}>
          去登录
        </SwitchLink>
      </p>
    </>
  );
}
