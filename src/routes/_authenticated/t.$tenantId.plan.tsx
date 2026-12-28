import {createFileRoute,Outlet} from "@tanstack/react-router";
export const Route=createFileRoute("/_authenticated/t/$tenantId/plan")({component:()=> <Outlet/>});
