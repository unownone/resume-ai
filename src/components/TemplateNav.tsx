import { Button } from "@unownone/destiny";
import { ArrowUpRight } from "lucide-react";

/** JSX keeps Radix Slot's Button props intact during Astro's static render. */
export function TemplateOpenEditor(){
 return <Button asChild variant="outline" size="sm" className="tpl-open-editor"><a href="/">Open editor <ArrowUpRight size={14} aria-hidden="true"/></a></Button>;
}
