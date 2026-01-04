// import { AssistantMessageProps, useChatContext } from "@copilotkit/react-ui";
// import MarkdownPreview from "@uiw/react-markdown-preview";
//
// export const AssistantMessage = (props: AssistantMessageProps) => {
//     const { icons } = useChatContext();
//     const {message, isLoading, subComponent } = props;
//
//     // const messageStyles = "px-4 rounded-xl pt-2";
//     const messageStyles = "";
//
//     return (
//         <div className="py-2">
//             <div className="flex items-start">
//                 <div className={messageStyles}>
//                     {message && <MarkdownPreview source={message.content} />}
//                     {isLoading && icons.spinnerIcon}
//                 </div>
//             </div>
//             <div className="my-2">{subComponent}</div>
//         </div>
//     )
// }