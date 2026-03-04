declare module "*.module.css"
declare module "*.module.less"
declare module "*.module.scss"
declare module "*.module.sass"
declare module "*.module.styl"
declare module "*.module.pcss"

declare module "react:*.svg" {
    import type { FunctionComponent, SVGProps } from "react"

    const value: FunctionComponent<SVGProps<SVGSVGElement>>
    export default value
}

declare module "*.gql"
declare module "*.graphql"

declare module "react:*"

declare module "https:*"

declare module "url:*" {
    const value: string
    export default value
}

declare module "data-text:*" {
    const value: string
    export default value
}

declare module "data-base64:*" {
    const value: string
    export default value
}

declare module "data-env:*" {
    const value: string
    export default value
}

declare module "data-text-env:*" {
    const value: string
    export default value
}

declare module "raw:*" {
    const value: string
    export default value
}

declare module "raw-env:*" {
    const value: string
    export default value
}
