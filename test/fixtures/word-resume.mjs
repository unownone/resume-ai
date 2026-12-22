// Fictional single-document resume fixture; no actual candidate data.
export const wordNativeFixture = {
  id:"fixture", folderId:"fixture", revision:12, name:"Alex Fictional",photo:"data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4QAXRXhpZgAAUFJJVkFURS1GSVhUVVJF/9sAQwAIBgYHBgUIBwcHCQkICgwUDQwLCwwZEhMPFB0aHx4dGhwcICQuJyAiLCMcHCg3KSwwMTQ0NB8nOT04MjwuMzQy/9sAQwEJCQkMCwwYDQ0YMiEcITIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy/8AAEQgAIAAYAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8A46iiitD50KKKKACiiigAooooA//Z",
  design:{font:"Liberation Sans",size:10,gap:7,margin:12,color:"#442266",align:"left",paper:"A4",typography:{date:{font:"Liberation Serif",size:9,italic:true}}},
  children:[
    {id:"name",type:"header",text:"Alex Fictional",typography:{size:21}},
    {id:"intro",type:"paragraph",text:"Early paragraph makes the document editable."},
    {id:"contact",type:"contact",text:"alex@example.invalid"},
    {id:"work",type:"section",text:"Experience",children:[
      {id:"employer",type:"experience",text:"Fictional Systems",children:[
        {id:"role1",type:"role",text:"Platform Engineer | Jan 2024 – Present",dates:"Jan 2024 – Present",children:[
          {id:"list1",type:"list",text:"",listStyle:{marker:"decimal"},children:[
            {id:"one",type:"bullet",text:"First item: public docs",richText:[{text:"First item: "},{text:"public",bold:true,href:"https://example.org/docs?a=1&b=2"},{text:" docs",italic:true,href:"https://example.org/docs?a=1&b=2"}]},
            {id:"two",type:"bullet",text:"Second item demonstrates list continuation."}
          ]}
        ]},
        {id:"role2",type:"role",text:"Associate Engineer",dates:"2022–2024",children:[
          {id:"list2",type:"list",text:"",listStyle:{marker:"decimal"},children:[
            {id:"three",type:"bullet",text:"Restarted item starts a new native list."}
          ]}
        ]}
      ]},
      {id:"marker",type:"paragraph",text:"REFLOW-WITNESS follows the editable paragraph."}
    ]},
    {id:"education",type:"section",text:"Education",pageBreakBefore:true,children:[{id:"degree",type:"paragraph",text:"Fictional Institute, Bachelor of Engineering"}]},
    {id:"skills",type:"section",text:"Skills",children:[{id:"skill",type:"paragraph",text:"Go, TypeScript, and PostgreSQL"}]},
    {id:"excluded",type:"section",text:"EXCLUDED SECTION",children:[{id:"private-link",type:"paragraph",text:"Excluded URL",richText:[{text:"Excluded URL",href:"https://example.invalid/excluded"}]}]},
    {id:"hidden",type:"paragraph",text:"NEVER EXPORT HIDDEN",hidden:true}
  ]
};
